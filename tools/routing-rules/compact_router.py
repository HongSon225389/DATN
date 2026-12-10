#!/usr/bin/env python3
"""Routing directly on the shared memory-mapped multimodal graph."""
from collections import defaultdict
from collections.abc import Mapping
import math
import numpy as np

from compact_graph import CompactGraph, PROFILE_INDEX
from experimental_router import Router
import turn_rules as tr


class NodeMapping(Mapping):
    def __init__(self, graph, profile_index):
        self.graph, self.profile_index = graph, profile_index
        self.bit = 1 << profile_index
    def __len__(self): return len(self.graph.nodes)
    def __iter__(self): return iter(range(len(self)))
    def __getitem__(self, index):
        if not isinstance(index,(int,np.integer)) or not 0 <= int(index) < len(self): raise KeyError(index)
        row=self.graph.nodes[int(index)]
        return {'osm_node_id':int(row['osm_node_id']),'lon':float(row['lon']),'lat':float(row['lat']),
                'terminal_port':bool(int(row['terminal_mask'])&self.bit),'snap_eligible':bool(int(row['snap_mask'])&self.bit)}


class EdgeMapping(Mapping):
    def __init__(self, graph, profile_index):
        self.graph,self.profile_index=graph,profile_index;self.bit=1<<profile_index
        self.indices=np.flatnonzero((graph.edges['access_mask']&self.bit)!=0).astype(np.int32)
    def __len__(self): return len(self.indices)
    def __iter__(self): return (int(value) for value in self.indices)
    def __getitem__(self,index):
        if not isinstance(index,(int,np.integer)) or not 0<=int(index)<len(self.graph.edges):raise KeyError(index)
        row=self.graph.edges[int(index)]
        if not int(row['access_mask'])&self.bit:raise KeyError(index)
        seconds=float(row['time_seconds'][self.profile_index])
        source=int(row['from_node'][self.profile_index]);target=int(row['to_node'][self.profile_index])
        return {'edge_id':int(index),'way_id':int(row['way_id']),'segment_index':int(row['segment_index']),
                'direction':'forward' if int(row['direction'])==1 else 'backward',
                'from_node':int(self.graph.nodes[source]['osm_node_id']),'to_node':int(self.graph.nodes[target]['osm_node_id']),
                'graph_from':source,'graph_to':target,
                'length_m':float(row['length_m']),'base_time_seconds':None if math.isnan(seconds) else seconds,
                'limit_status':'missing' if int(row['limit_missing_mask'])&self.bit else 'tagged','speed_assumed':True}


class AdjacencyMapping(Mapping):
    def __init__(self,offsets,edges):self.offsets,self.edges=offsets,edges
    def __len__(self):return len(self.offsets)-1
    def __iter__(self):return iter(range(len(self)))
    def __getitem__(self,node):
        if not isinstance(node,(int,np.integer)) or not 0<=int(node)<len(self):raise KeyError(node)
        start,end=int(self.offsets[int(node)]),int(self.offsets[int(node)+1]);return tuple(int(value) for value in self.edges[start:end])
    def get(self,node,default=None):
        try:return self[node]
        except KeyError:return default


class ComponentMapping(Mapping):
    def __init__(self,labels):self.labels=labels
    def __len__(self):return len(self.labels)
    def __iter__(self):return iter(range(len(self)))
    def __getitem__(self,node):
        if not isinstance(node,(int,np.integer)) or not 0<=int(node)<len(self):raise KeyError(node)
        return int(self.labels[int(node)])
    def get(self,node,default=None):
        try:return self[node]
        except KeyError:return default


class CompactRouter(Router):
    """Router-compatible search without expanding topology into dictionaries."""
    def __init__(self,compact,profile):
        self.compact,self.profile_name=compact,profile;view=compact.profile(profile);index=PROFILE_INDEX[profile]
        nodes=NodeMapping(compact,index);edges=EdgeMapping(compact,index);metadata=view['metadata']
        self.g={**metadata,'profile':profile,'nodes':nodes,'edges':edges,'turn_records':view['turn_records']}
        self.g['_compact_router']=self
        self.edges=edges;self.adj=AdjacencyMapping(view['adjacency_offsets'],view['adjacency_edges'])
        self.weak={'distance':ComponentMapping(view['distance_components']),'time':ComponentMapping(view['time_components'])}
        self.edge_grid_size=None;self.edge_grid=None;self.edge_keys={};self.blocked_edges=set();self.edge_time_multipliers={}
        self.records=view['turn_records'];self.last=defaultdict(set);self.first=defaultdict(set);self.limit=1;self.prefixes=set()
        for record_index,record in enumerate(self.records):
            if record['profile']!=profile:raise ValueError('Turn record profile does not match compact graph')
            if record['status']=='ready':
                for pattern in record.get('patterns',[]):self.last[tr.seg_key(pattern['incoming'])].add(record_index)
                for pattern in record.get('sequence_patterns',[]):
                    keys=tuple(tr.seg_key(segment) for segment in pattern['segments']);self.first[keys[0]].add(record_index)
                    self.limit=max(self.limit,len(keys)-1);self.prefixes.update(keys[:n] for n in range(1,len(keys)))
            elif record['status'] in {'unresolved','invalid'}:
                for segment in record.get('incoming_guards',[]):self.last[tr.seg_key(segment)].add(record_index)
        self.distance_heuristic_scale,self.time_heuristic_scale=self._heuristic_scales(index,edges.indices)

    def _heuristic_scales(self,profile_index,selected):
        rows=self.compact.edges[selected];starts=rows['from_node'][:,profile_index];ends=rows['to_node'][:,profile_index]
        a,b=self.compact.nodes[starts],self.compact.nodes[ends];mean=np.radians((a['lat']+b['lat'])*.5)
        dx=np.radians(b['lon']-a['lon'])*np.cos(mean);dy=np.radians(b['lat']-a['lat']);geographic=6371008.8*np.sqrt(dx*dx+dy*dy)
        valid=geographic>0;distance_scale=float(np.min(rows['length_m'][valid]/geographic[valid])) if np.any(valid) else 0.0
        seconds=rows['time_seconds'][:,profile_index];timed=~np.isnan(seconds)
        max_mps=float(np.max(rows['length_m'][timed]/seconds[timed])) if np.any(timed) else 0.0
        return distance_scale,distance_scale/max_mps if max_mps>0 else 0.0

    def candidate_edge_ids(self,point,max_m):
        index=PROFILE_INDEX[self.profile_name];selected=self.edges.indices;rows=self.compact.edges[selected]
        starts=rows['from_node'][:,index];ends=rows['to_node'][:,index];a,b=self.compact.nodes[starts],self.compact.nodes[ends]
        lat_delta=max_m/111320.;lon_delta=max_m/(111320.*max(.01,math.cos(math.radians(point[1]))))
        mask=((np.maximum(a['lon'],b['lon'])>=point[0]-lon_delta)&(np.minimum(a['lon'],b['lon'])<=point[0]+lon_delta)&
              (np.maximum(a['lat'],b['lat'])>=point[1]-lat_delta)&(np.minimum(a['lat'],b['lat'])<=point[1]+lat_delta))
        return selected[mask].tolist()

    def edge_ids_in_bbox(self,west,south,east,north):
        index=PROFILE_INDEX[self.profile_name];selected=self.edges.indices;rows=self.compact.edges[selected]
        starts=rows['from_node'][:,index];ends=rows['to_node'][:,index];a,b=self.compact.nodes[starts],self.compact.nodes[ends]
        mask=((np.maximum(a['lon'],b['lon'])>=west)&(np.minimum(a['lon'],b['lon'])<=east)&
              (np.maximum(a['lat'],b['lat'])>=south)&(np.minimum(a['lat'],b['lat'])<=north))
        return selected[mask].tolist()


class CompactRuntimeDataset:
    def __init__(self,directory):
        self.compact=CompactGraph(directory,verify=True);self.runtime_mode=True
        self.routers={name:CompactRouter(self.compact,name) for name in PROFILE_INDEX}
        self.graphs={name:router.g for name,router in self.routers.items()}
    def router(self,profile):
        if profile not in PROFILE_INDEX:raise KeyError(profile)
        return self.routers[profile]
    def info(self,profile,weight='distance',kind='wcc'):
        if profile not in PROFILE_INDEX or weight not in {'distance','time'} or kind not in {'wcc','scc'}:raise ValueError('Invalid filter')
        graph=self.graphs[profile]
        return {'graph_version':graph.get('graph_version'),'profile':profile,'weight':weight,'kind':kind,'summary':graph.get('summary',{}),'runtime_mode':True,'components':[],'component_count':None,'pending':[]}
    def viewport(self,*args,**kwargs):raise ValueError('Graph inspection is unavailable in runtime mode')
    def detail(self,profile,edge_id):
        edge=self.graphs[profile]['edges'][int(edge_id)];return {**edge,'osm_url':f"https://www.openstreetmap.org/way/{edge['way_id']}"}
