"""Approved congestion points increase time cost without closing graph edges."""
import math
from experimental_router import coordinate
from edge_attachment import project

VERSION='hanoi-traffic-overlay-0.1.0'

class TrafficOverlay:
    def __init__(self,document,evaluated_at=None):
        if not isinstance(document,dict) or document.get('type')!='FeatureCollection':raise ValueError('Lớp tắc nghẽn phải là FeatureCollection')
        self.document=document;self.evaluated_at=evaluated_at
        for feature in document.get('features',[]):
            geometry=feature.get('geometry',{});props=feature.get('properties',{})
            coords=geometry.get('coordinates')
            if geometry.get('type')!='LineString' or not isinstance(coords,list) or len(coords)!=2:raise ValueError('Đoạn tắc nghẽn phải có điểm đầu và cuối')
            coordinate(coords[0]);coordinate(coords[1])
            width=props.get('corridor_width_m');multiplier=props.get('time_multiplier')
            if not isinstance(width,(int,float)) or not 5<=width<=200:raise ValueError('Độ rộng hành lang tắc nghẽn không hợp lệ')
            if not isinstance(multiplier,(int,float)) or not 1.05<=multiplier<=10:raise ValueError('Hệ số tắc nghẽn không hợp lệ')
            if props.get('direction','both') not in {'both','forward','reverse'}:raise ValueError('Chiều tắc nghẽn không hợp lệ')
    def for_graph(self,graph):
        multipliers={};decisions=[];nodes=graph['nodes'];profile=graph['profile']
        for feature in self.document.get('features',[]):
            props=feature['properties']
            if profile not in props.get('profiles',[]):continue
            start,end=feature['geometry']['coordinates'];width=float(props['corridor_width_m']);factor=float(props['time_multiplier']);direction=props.get('direction','both');matched=[]
            compact=graph.get('_compact_router')
            if compact:
                lat_delta=width/111320;lon_delta=width/(111320*max(.01,math.cos(math.radians((start[1]+end[1])*.5))))
                edge_ids=compact.edge_ids_in_bbox(min(start[0],end[0])-lon_delta,min(start[1],end[1])-lat_delta,max(start[0],end[0])+lon_delta,max(start[1],end[1])+lat_delta)
            else:edge_ids=graph['edges']
            for eid in edge_ids:
                edge=graph['edges'][eid]
                na=nodes[edge['graph_from']];nb=nodes[edge['graph_to']];a=[na['lon'],na['lat']];b=[nb['lon'],nb['lat']]
                offsets=[project(start,a,b)[2],project(end,a,b)[2],project(a,start,end)[2],project(b,start,end)[2]]
                line_dx=end[0]-start[0];line_dy=end[1]-start[1];edge_dx=b[0]-a[0];edge_dy=b[1]-a[1]
                aligned=line_dx*edge_dx+line_dy*edge_dy
                norms=((line_dx*line_dx+line_dy*line_dy)*(edge_dx*edge_dx+edge_dy*edge_dy))**0.5
                parallel=norms>0 and abs(aligned)/norms>=0.5
                direction_ok=direction=='both' or (direction=='forward' and aligned>0) or (direction=='reverse' and aligned<0)
                if min(offsets)<=width and parallel and direction_ok:
                    multipliers[eid]=max(multipliers.get(eid,1.0),factor);matched.append(eid)
            decisions.append({'event_id':props.get('event_id'),'matched_edge_count':len(matched),'time_multiplier':factor})
        return {'overlay_version':VERSION,'evaluated_at':self.evaluated_at,'edge_time_multipliers':multipliers,'decisions':decisions}
