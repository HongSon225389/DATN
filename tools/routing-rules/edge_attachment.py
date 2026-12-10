"""Per-request directed edge attachment; source graph remains immutable."""
from collections import ChainMap, defaultdict
from copy import copy
import math
from experimental_router import Router, coordinate, distance

def project(point,a,b):
    scale=math.cos(math.radians(point[1]));dx=(b[0]-a[0])*scale;dy=b[1]-a[1]
    den=dx*dx+dy*dy
    t=0 if den==0 else max(0,min(1,((point[0]-a[0])*scale*dx+(point[1]-a[1])*dy)/den))
    pos=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]
    return t,pos,distance(point,pos)

def candidates(router,point,weight,max_m):
    coordinate(point);groups={}
    grid_size=getattr(router,'edge_grid_size',None);grid=getattr(router,'edge_grid',None)
    if hasattr(router,'candidate_edge_ids'):
        edge_ids=router.candidate_edge_ids(point,max_m)
    elif grid_size and grid is not None:
        lat_delta=max_m/111320
        lon_delta=max_m/(111320*max(.01,math.cos(math.radians(point[1]))))
        gx0=math.floor((point[0]-lon_delta)/grid_size);gx1=math.floor((point[0]+lon_delta)/grid_size)
        gy0=math.floor((point[1]-lat_delta)/grid_size);gy1=math.floor((point[1]+lat_delta)/grid_size)
        edge_ids={eid for gx in range(gx0,gx1+1) for gy in range(gy0,gy1+1) for eid in grid.get((gx,gy),())}
    else:edge_ids=set(router.edges)
    for eid in sorted(edge_ids):
        e=router.edges[eid]
        if weight=='time' and e['base_time_seconds'] is None:continue
        ns=router.g['nodes'];a=ns[e['graph_from']];b=ns[e['graph_to']]
        t,pos,offset=project(point,[a['lon'],a['lat']],[b['lon'],b['lat']])
        if offset>max_m:continue
        if (t<1e-9 and (a.get('terminal_port') or not a.get('snap_eligible',False))) or (t>1-1e-9 and (b.get('terminal_port') or not b.get('snap_eligible',False))):continue
        key=(e['way_id'],e['segment_index'])
        if key not in groups:
            groups[key]={'edge_id':eid,'way_id':e['way_id'],'segment_index':e['segment_index'],'name':e.get('name',''),'highway':e.get('highway',''),'position':pos,'offset_m':offset,'directions':[]}
        groups[key]['directions'].append(eid)
    # Keep the geometrically nearest perpendicular projection first. A
    # ``service`` road can be a valid, connected lakeside/access road; road
    # class alone is not evidence that it must be discarded. Connectivity and
    # profile access are checked when pairing the two endpoints below.
    return sorted(groups.values(),key=lambda x:(x['offset_m'],x['edge_id']))

def candidate_components(router,candidate,weight,role):
    """Weak components reachable after leaving/while entering an attachment."""
    endpoint='graph_to' if role=='start' else 'graph_from'
    return {router.weak[weight].get(router.edges[eid][endpoint]) for eid in candidate['directions']}

def compatible_pairs(router,starts,ends,weight,limit=128):
    pairs=[]
    for start_index,start_candidate in enumerate(starts[:limit]):
        start_components=candidate_components(router,start_candidate,weight,'start')
        for end_index,end_candidate in enumerate(ends[:limit]):
            if start_components & candidate_components(router,end_candidate,weight,'end'):
                pairs.append((start_candidate['offset_m']+end_candidate['offset_m'],max(start_index,end_index),start_candidate,end_candidate))
    return sorted(pairs,key=lambda item:(item[0],item[1],item[2]['edge_id'],item[3]['edge_id']))

def route_edges(router,start,end,weight='distance',mode='strict',max_snap_m=100,max_states=500000,max_seconds=60,start_edge=None,end_edge=None,blocked_edge_ids=None,edge_time_multipliers=None,_candidate_lists=None):
    # Delegate validation and coverage semantics to the established search.
    if mode not in {'strict','diagnostic'} or weight not in {'distance','time'} or not 0<max_snap_m<=500:raise ValueError('Chế độ/trọng số/giới hạn nối không hợp lệ')
    coordinate(start);coordinate(end)
    if mode=='strict' and not router.g['strict_coverage_complete']:
        return router.route(start,end,weight,mode,max_snap_m,max_states,max_seconds)
    ca,cb=_candidate_lists or (candidates(router,start,weight,max_snap_m),candidates(router,end,weight,max_snap_m))
    def choose(cs,selected):
        if selected:
            for c in cs:
                if selected in c['directions']:return c
            raise ValueError('Đoạn đường đã chọn không hợp lệ trong bán kính nối')
        return cs[0] if cs else None
    a,b=choose(ca,start_edge),choose(cb,end_edge)
    # For automatically selected endpoints, choose the nearest geometrically
    # ranked pair that can actually share a route component.  This prevents a
    # lake/campus centroid from attaching to an isolated internal service way.
    pairs=compatible_pairs(router,ca,cb,weight)
    if not start_edge and not end_edge and pairs:
        _,_,a,b=pairs[0]
    if a is None or b is None:
        return {'state':'snap_not_found','route':None,'mode':mode,'coverage_complete':router.g['strict_coverage_complete'],'attachment_method':'edge_projection','start_candidates':ca[:8],'end_candidates':cb[:8]}
    blocked=set(blocked_edge_ids or [])
    for role,c in [('start',a),('end',b)]:
        selected=router.edges[c['edge_id']];ns=router.g['nodes'];na=ns[selected['graph_from']];nb=ns[selected['graph_to']]
        fraction=project(c['position'],[na['lon'],na['lat']],[nb['lon'],nb['lat']])[0]
        if blocked.intersection(c['directions']) and 1e-9<fraction<1-1e-9:
            return {'state':'endpoint_blocked_by_flood','blocked_endpoint':role,'route':None,'mode':mode,'coverage_complete':router.g['strict_coverage_complete'],'attachment_method':'edge_projection','snapped_start':a,'snapped_end':b,'start_candidates':ca[:8],'end_candidates':cb[:8]}
    multipliers={eid:float(value) for eid,value in (edge_time_multipliers or {}).items()}
    added_nodes={};added_edges={};added_adj=defaultdict(list);partials={}
    nodes=ChainMap(added_nodes,router.g['nodes']);edges=ChainMap(added_edges,router.edges)
    def attach(c,point,role):
        e=router.edges[c['edge_id']];na=nodes[e['graph_from']];nb=nodes[e['graph_to']]
        t,pos,offset=project(point,[na['lon'],na['lat']],[nb['lon'],nb['lat']])
        gid=e['graph_from'] if t<1e-9 else e['graph_to'] if t>1-1e-9 else '@'+role
        if isinstance(gid,str) and gid.startswith('@'):added_nodes[gid]={'osm_node_id':None,'lon':pos[0],'lat':pos[1],'snap_eligible':True,'terminal_port':False}
        return {**c,'graph_node':gid,'osm_node_id':nodes[gid]['osm_node_id'],'fraction':t}
    a=attach(a,start,'start');b=attach(b,end,'end')
    def part(eid,lo,hi,src,dst,label):
        if hi-lo<=1e-9 or eid in blocked:return
        e=router.edges[eid];pid='@'+label+':'+str(eid)
        added_edges[pid]={**e,'edge_id':pid,'graph_from':src,'graph_to':dst,'length_m':e['length_m']*(hi-lo),'base_time_seconds':None if e['base_time_seconds'] is None else e['base_time_seconds']*(hi-lo)}
        added_adj[src].append(pid)
        partials[pid]={'source_edge_id':eid,'from_fraction':lo,'to_fraction':hi}
        if eid in multipliers:multipliers[pid]=multipliers[eid]
    for c,point,role in [(a,start,'start'),(b,end,'end')]:
        if not isinstance(c['graph_node'],str) or not c['graph_node'].startswith('@'):continue
        for eid in c['directions']:
            e=router.edges[eid];na=nodes[e['graph_from']];nb=nodes[e['graph_to']]
            t,_,_=project(point,[na['lon'],na['lat']],[nb['lon'],nb['lat']])
            if role=='start':part(eid,t,1,c['graph_node'],e['graph_to'],'start')
            else:part(eid,0,t,e['graph_from'],c['graph_node'],'end')
    if (a['way_id'],a['segment_index'])==(b['way_id'],b['segment_index']) and a['graph_node']!=b['graph_node']:
        for eid in set(a['directions'])&set(b['directions']):
            e=router.edges[eid];na=nodes[e['graph_from']];nb=nodes[e['graph_to']];pa=[na['lon'],na['lat']];pb=[nb['lon'],nb['lat']]
            lo=project(a['position'],pa,pb)[0];hi=project(b['position'],pa,pb)[0]
            part(eid,lo,hi,a['graph_node'],b['graph_node'],'direct')
    if distance(a['position'],b['position'])<0.001 and (a['way_id'],a['segment_index'])==(b['way_id'],b['segment_index']):b['graph_node']=a['graph_node']
    # Keep the million-edge base graph immutable. Only virtual endpoint edges,
    # blocked edges and time multipliers live in this request-local overlay.
    local=copy(router)
    local.g={**router.g,'nodes':nodes,'edges':edges}
    local.edges=edges
    local.adj=ChainMap({src:list(router.adj.get(src,()))+ids for src,ids in added_adj.items()},router.adj)
    # Router.route performs a cheap weak-component guard before Dijkstra. The
    # request-local attachment nodes do not exist in the frozen graph index, so
    # leaving them unmapped makes a valid virtual-to-real endpoint pair look
    # disconnected (None != real component id). Inherit the component from the
    # directed road endpoint to which each virtual node is attached.
    # Keep compact component arrays shared; only virtual endpoint labels are
    # request-local. Converting these mappings to dict would expand ~1M rows.
    local.weak={key:ChainMap({},value) for key,value in router.weak.items()}
    if isinstance(a['graph_node'],str) and a['graph_node'].startswith('@'):
        local.weak[weight][a['graph_node']]=next(iter(candidate_components(router,a,weight,'start')))
    if isinstance(b['graph_node'],str) and b['graph_node'].startswith('@'):
        local.weak[weight][b['graph_node']]=next(iter(candidate_components(router,b,weight,'end')))
    local.blocked_edges=blocked
    local.edge_time_multipliers=multipliers
    local.snap=lambda point,role,weight,max_m: a if role=='start' else b
    r=local.route(start,end,weight,mode,max_snap_m,max_states,max_seconds)
    r['attachment_method']='edge_projection';r['start_candidates']=ca[:8];r['end_candidates']=cb[:8]
    r['partial_edges']={eid:partials[eid] for eid in r.get('edge_ids',[]) if eid in partials}
    source_ids=[partials.get(eid,{}).get('source_edge_id',eid) for eid in r.get('edge_ids',[])]
    applied={eid:float(multipliers[eid]) for eid in source_ids if eid in multipliers}
    r['traffic_multiplier_edges']=applied
    r['traffic_adjusted']=bool(applied) and weight=='time'
    r['warnings']=[w for w in r.get('warnings',[]) if not w.startswith(('Node snapping','Not shortest over'))]+['Endpoint projected perpendicularly to a nearby eligible road segment','Off-road access connector is visual only and excluded from route cost']
    if r['state']=='same_snapped_node':r['state']='same_attachment'
    if r['state']=='no_route' and not start_edge and not end_edge:
        pairs=compatible_pairs(router,ca,cb,weight)
        attempts=[{'start_edge':a['edge_id'],'end_edge':b['edge_id'],'state':r['state']}]
        for _,_,start_candidate,end_candidate in pairs:
            if start_candidate['edge_id']==a['edge_id'] and end_candidate['edge_id']==b['edge_id']:continue
            alternative=route_edges(router,start,end,weight,mode,max_snap_m,max_states,max_seconds,start_candidate['edge_id'],end_candidate['edge_id'],blocked_edge_ids,edge_time_multipliers,(ca,cb))
            attempts.append({'start_edge':start_candidate['edge_id'],'end_edge':end_candidate['edge_id'],'state':alternative['state']})
            if alternative['state']=='found':
                alternative['attachment_attempts']=attempts
                return alternative
            if len(attempts)>=8:break
        r['attachment_attempts']=attempts
    return r
