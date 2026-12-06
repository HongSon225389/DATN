import unittest
from traffic_overlay import TrafficOverlay

class TrafficOverlayTests(unittest.TestCase):
    def test_point_adds_multiplier_without_blocking_edge(self):
        graph={'profile':'car','nodes':{'a':{'lon':105.8,'lat':21.0},'b':{'lon':105.801,'lat':21.0}},'edges':{'e':{'graph_from':'a','graph_to':'b'}}}
        overlay=TrafficOverlay({'type':'FeatureCollection','features':[{'type':'Feature','geometry':{'type':'LineString','coordinates':[[105.8,21.0],[105.801,21.0]]},'properties':{'corridor_width_m':25,'direction':'both','time_multiplier':2,'profiles':['car']}}]})
        result=overlay.for_graph(graph)
        self.assertEqual(result['edge_time_multipliers'],{'e':2.0})
        self.assertEqual(result['decisions'][0]['matched_edge_count'],1)

    def test_other_vehicle_is_not_affected(self):
        graph={'profile':'walking','nodes':{'a':{'lon':105.8,'lat':21.0},'b':{'lon':105.801,'lat':21.0}},'edges':{'e':{'graph_from':'a','graph_to':'b'}}}
        overlay=TrafficOverlay({'type':'FeatureCollection','features':[{'type':'Feature','geometry':{'type':'LineString','coordinates':[[105.8,21.0],[105.801,21.0]]},'properties':{'corridor_width_m':25,'direction':'both','time_multiplier':2,'profiles':['car']}}]})
        self.assertEqual(overlay.for_graph(graph)['edge_time_multipliers'],{})

    def test_crossing_perpendicular_road_is_not_affected(self):
        graph={'profile':'car','nodes':{'a':{'lon':105.8005,'lat':20.9995},'b':{'lon':105.8005,'lat':21.0005}},'edges':{'cross':{'graph_from':'a','graph_to':'b'}}}
        overlay=TrafficOverlay({'type':'FeatureCollection','features':[{'type':'Feature','geometry':{'type':'LineString','coordinates':[[105.8,21.0],[105.801,21.0]]},'properties':{'corridor_width_m':25,'direction':'both','time_multiplier':2,'profiles':['car']}}]})
        self.assertEqual(overlay.for_graph(graph)['edge_time_multipliers'],{})

    def test_forward_direction_does_not_affect_reverse_edge(self):
        graph={'profile':'car','nodes':{'a':{'lon':105.8,'lat':21.0},'b':{'lon':105.801,'lat':21.0}},'edges':{'forward':{'graph_from':'a','graph_to':'b'},'reverse':{'graph_from':'b','graph_to':'a'}}}
        overlay=TrafficOverlay({'type':'FeatureCollection','features':[{'type':'Feature','geometry':{'type':'LineString','coordinates':[[105.8,21.0],[105.801,21.0]]},'properties':{'corridor_width_m':25,'direction':'forward','time_multiplier':2,'profiles':['car']}}]})
        self.assertEqual(overlay.for_graph(graph)['edge_time_multipliers'],{'forward':2.0})

if __name__=='__main__':unittest.main()
