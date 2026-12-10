#!/usr/bin/env python3
"""Read-only localhost graph inspection server, fixed static allowlist."""
import argparse
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import json
from pathlib import Path
import sys
from urllib.parse import parse_qs,urlsplit
from inspect_graph import Dataset
from experimental_router import Router
import threading
import gc
import os
from route_timing import parse_request,estimate

STATIC=Path(__file__).with_name('graph-viewer')

class RouterPool:
    """Bound memory while allowing concurrent requests on loaded profiles."""
    def __init__(self,data,routers=None,max_cached=1):
        self.data=data
        self.max_cached=max_cached if hasattr(data.graphs,'unload') else None
        self.entries={profile:{'router':router,'active':0,'used':index} for index,(profile,router) in enumerate((routers or {}).items(),1)}
        if routers is not None:routers.clear()
        self.loading=set();self.clock=len(self.entries);self.condition=threading.Condition()

    def acquire(self,profile):
        victim=None
        with self.condition:
            while True:
                entry=self.entries.get(profile)
                if entry is not None:
                    self.clock+=1;entry['used']=self.clock;entry['active']+=1
                    return entry['router']
                if profile in self.loading:
                    self.condition.wait();continue
                if self.max_cached is not None and len(self.entries)+len(self.loading)>=self.max_cached:
                    available=[(entry['used'],name) for name,entry in self.entries.items() if entry['active']==0]
                    if not available:
                        self.condition.wait();continue
                    victim=min(available)[1]
                    victim_entry=self.entries.pop(victim)
                else:victim_entry=None
                self.loading.add(profile);break
        try:
            if victim_entry is not None:
                del victim_entry
                self.data.graphs.unload(victim)
                gc.collect()
                print(f'Released {victim} routing data before loading {profile}.',flush=True)
            router=self.data.router(profile) if hasattr(self.data,'router') else Router(self.data.graphs[profile])
        except Exception:
            with self.condition:
                self.loading.discard(profile);self.condition.notify_all()
            raise
        with self.condition:
            self.clock+=1
            self.entries[profile]={'router':router,'active':1,'used':self.clock}
            self.loading.discard(profile);self.condition.notify_all()
        print(f'{profile} ready (distance heuristic={router.distance_heuristic_scale:.6f}, time heuristic={router.time_heuristic_scale:.6f})',flush=True)
        return router

    def release(self,profile,router):
        with self.condition:
            entry=self.entries.get(profile)
            if entry is not None and entry['router'] is router:
                entry['active']=max(0,entry['active']-1)
            self.condition.notify_all()

def handler_for(data,routers=None):
    router_pool=RouterPool(data,routers)

    class Handler(BaseHTTPRequestHandler):
        def respond(self,status,payload,mime='application/json; charset=utf-8'):
            body=payload if isinstance(payload,bytes) else json.dumps(payload,ensure_ascii=False,allow_nan=False).encode('utf-8')
            try:
                self.send_response(status);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(body)));self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Referrer-Policy','strict-origin-when-cross-origin');self.end_headers();self.wfile.write(body)
            except OSError:self.close_connection=True
        def route(self,q,overlay=None,traffic=None):
            one=lambda k,default:q.get(k,[default])[0];profile=one('profile','car');weight=one('weight','distance')
            if profile not in data.graphs:raise ValueError('Phương tiện không hợp lệ')
            timing=parse_request(one('schedule_mode',None),one('schedule_at',None))
            router=router_pool.acquire(profile)
            try:
                args=([float(v) for v in one('start','').split(',')],[float(v) for v in one('end','').split(',')],weight,one('mode','strict'),float(one('max_snap','100')))
                options={'start_edge':one('start_edge',None),'end_edge':one('end_edge',None)}
                if one('avoid_flood','false') not in {'true','false'}:raise ValueError('avoid_flood không hợp lệ')
                selected=overlay or getattr(data,'flood',None)
                traffic_result=traffic.for_graph(router.g) if traffic is not None else {'edge_time_multipliers':{},'decisions':[]}
                options['edge_time_multipliers']=traffic_result['edge_time_multipliers']
                if one('avoid_flood','false')=='true':
                    if selected is None:raise ValueError('Chưa nạp vùng ngập')
                    comparison=selected.compare(router,*args,**options);result={**comparison['avoided'],'baseline':comparison['baseline'],'flood_overlay':comparison['overlay'],'distance_delta_m':comparison['distance_delta_m']}
                else:result=router.route_edges(*args,**options)
                if traffic is not None:result['traffic_overlay']=traffic_result
                result=estimate(result,timing)
                if 'baseline' in result:result['baseline']=estimate(result['baseline'],timing)
                self.respond(200,result)
            finally:router_pool.release(profile,router)
        def do_POST(self):
            url=urlsplit(self.path)
            if self.headers.get('Host','') not in {f'localhost:{self.server.server_port}',f'127.0.0.1:{self.server.server_port}'}:self.respond(403,{'message':'Chỉ localhost'});return
            if url.path not in {'/api/route-with-flood','/api/route-with-overlays'}:self.send_error(501,"Unsupported method ('POST')");return
            try:
                size=int(self.headers.get('Content-Length','0'))
                if not 1<=size<=1024*1024:raise ValueError('Kích thước body không hợp lệ')
                body=json.loads(self.rfile.read(size));params=body.get('params',{});q={k:[str(v)] for k,v in params.items()}
                flood=None;traffic=None
                if body.get('flood') is not None:
                    from flood_overlay import Overlay
                    flood=Overlay(body.get('flood'),body.get('evaluated_at'))
                if body.get('traffic') is not None:
                    from traffic_overlay import TrafficOverlay
                    traffic=TrafficOverlay(body.get('traffic'),body.get('evaluated_at'))
                self.route(q,flood,traffic)
            except (ValueError,TypeError,KeyError,json.JSONDecodeError) as exc:self.respond(400,{'message':str(exc) or 'Dữ liệu vùng ngập không hợp lệ'})
            except Exception as exc:
                print('Lỗi xử lý yêu cầu:',repr(exc),file=sys.stderr,flush=True)
                self.respond(500,{'message':'Dịch vụ tìm đường tạm thời chưa xử lý được yêu cầu'})
        def do_GET(self):
            url=urlsplit(self.path);q=parse_qs(url.query);one=lambda k,default:q.get(k,[default])[0]
            if self.headers.get('Host','') not in {f'localhost:{self.server.server_port}',f'127.0.0.1:{self.server.server_port}'}:
                self.respond(403,{'message':'Chỉ localhost'});return
            try:
                profile=one('profile','car');weight=one('weight','distance');kind=one('kind','wcc')
                if url.path=='/api/route':
                    self.route(q)
                elif url.path=='/api/review':
                    review=getattr(data,'review',None)
                    self.respond(200,review.catalog() if review else {'records':[],'sources':[],'notice':'Chưa nạp hồ sơ rà soát'})
                elif url.path=='/api/review-edge':
                    review=getattr(data,'review',None)
                    if review is None:raise ValueError('Chưa nạp hồ sơ rà soát')
                    self.respond(200,review.edge_feature(profile,one('edge','')))
                elif url.path=='/api/review-candidates':
                    review=getattr(data,'review',None)
                    if review is None:raise ValueError('Chưa nạp hồ sơ rà soát')
                    self.respond(200,review.candidates(one('event',''),profile))
                elif url.path=='/api/flood':
                    overlay=getattr(data,'flood',None)
                    self.respond(200,overlay.for_graph(data.graphs[profile]) if overlay else {'data_mode':'not_loaded','blocked_edges':{},'active_regions':{'type':'FeatureCollection','features':[]}})
                elif url.path=='/api/info':self.respond(200,data.info(profile,weight,kind))
                elif url.path=='/api/viewport':self.respond(200,data.viewport(profile,weight,kind,[float(n) for n in one('bbox','').split(',')],int(one('component','0'))))
                elif url.path=='/api/detail':self.respond(200,data.detail(profile,one('edge','')))
                elif url.path=='/favicon.ico':self.respond(204,b'','image/x-icon')
                elif url.path in {'/','/app.js','/style.css','/vendor/leaflet.js','/vendor/leaflet.css','/review.js'}:
                    name='index.html' if url.path=='/' else url.path[1:]
                    mime='text/html; charset=utf-8' if name.endswith('.html') else 'text/css' if name.endswith('.css') else 'text/javascript; charset=utf-8'
                    self.respond(200,(STATIC/name).read_bytes(),mime)
                else:self.respond(404,{'message':'Không có tài nguyên'})
            except KeyError:self.respond(404,{'message':'Không có đối tượng'})
            except (ValueError,TypeError) as exc:
                print('Yêu cầu không hợp lệ:',repr(exc),file=sys.stderr,flush=True)
                self.respond(400,{'message':str(exc) if url.path.startswith('/api/review') else 'Tham số không hợp lệ'})
            except OSError:self.respond(500,{'message':'Không đọc được giao diện'})
            except Exception as exc:
                print('Lỗi xử lý yêu cầu:',repr(exc),file=sys.stderr,flush=True)
                self.respond(500,{'message':'Dịch vụ tìm đường tạm thời chưa xử lý được yêu cầu'})
    return Handler

def main():
    p=argparse.ArgumentParser(description='Dịch vụ tìm đường chạy tại localhost')
    p.add_argument('--edge-scenario',type=Path);p.add_argument('--evidence',type=Path,default=Path(__file__).with_name('historical-evidence')/'intake-20250930.json');p.add_argument('--flood',type=Path);p.add_argument('--graph',type=Path);p.add_argument('--compact',type=Path);p.add_argument('--snapshot',type=Path);p.add_argument('--port',type=int,default=8766);p.add_argument('--runtime',action='store_true',help='Nạp từng profile theo yêu cầu, bỏ phân tích inspection tốn RAM')
    p.add_argument('--preload',choices=('none','car','motorcycle','walking'),default=os.environ.get('ROUTER_PRELOAD','none'),help='Preload one routing profile and its spatial index before accepting requests')
    a=p.parse_args()
    try:
        if not 1<=a.port<=65535:raise ValueError('Port không hợp lệ')
        if bool(a.graph)==bool(a.compact):raise ValueError('Chọn đúng một nguồn --graph hoặc --compact')
        if a.compact:
            from compact_router import CompactRuntimeDataset
            print('Đang xác minh graph dùng chung...',flush=True);data=CompactRuntimeDataset(a.compact)
        elif a.runtime:
            from runtime_dataset import RuntimeDataset
            print('Đang xác minh snapshot cho runtime...',flush=True);data=RuntimeDataset(a.graph,a.snapshot)
        else:
            print('Đang đọc graph và tính thành phần liên thông...',flush=True);data=Dataset(a.graph,a.snapshot)
        if not a.runtime and a.evidence.is_file():
            from historical_review import HistoricalReview
            data.review=HistoricalReview(data,a.evidence)
        if a.flood and a.edge_scenario:raise ValueError('Chọn một lớp: --flood hoặc --edge-scenario')
        if a.edge_scenario:
            from edge_closure_scenario import EdgeScenario
            scenario=json.loads(a.edge_scenario.read_text(encoding='utf-8-sig'))
            data.flood=EdgeScenario(scenario,data.meta,data.graphs[scenario['profile']])
            print('GIẢ LẬP — chặn đúng hai cạnh từ phiếu; không xác nhận ngập thật',flush=True)
        if a.flood:
            from flood_overlay import Overlay
            data.flood=Overlay(json.loads(a.flood.read_text(encoding='utf-8-sig')))
            print('Vùng ngập:',data.flood.document['data_mode'],'— đánh giá tại thời điểm graph',flush=True)
        routers={}
        if a.preload!='none':
            print(f'Đang nạp sẵn graph {a.preload} và lập chỉ mục không gian...',flush=True)
            routers[a.preload]=data.router(a.preload) if hasattr(data,'router') else Router(data.graphs[a.preload])
            print(f'Hệ số dẫn đường {a.preload}: khoảng cách={routers[a.preload].distance_heuristic_scale:.6f}, thời gian={routers[a.preload].time_heuristic_scale:.6f}',flush=True)
            print(f'Graph {a.preload} đã sẵn sàng.',flush=True)
        server=ThreadingHTTPServer(('127.0.0.1',a.port),handler_for(data,routers));print(f'Dịch vụ tìm đường sẵn sàng tại http://localhost:{a.port} — Ctrl+C để dừng.',flush=True)
        try:server.serve_forever()
        except KeyboardInterrupt:pass
        finally:server.server_close()
        return 0
    except (OSError,ValueError,KeyError,TypeError) as exc:print('LỖI:',exc,file=sys.stderr);return 1

if __name__=='__main__':sys.exit(main())
