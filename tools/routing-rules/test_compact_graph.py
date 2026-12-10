import tempfile
from collections.abc import Mapping
from pathlib import Path
import unittest

import numpy as np

from compact_graph import CompactGraph, CompactGraphBuilder, PROFILES
from compact_router import CompactRouter


def graph(profile, edges):
    nodes = {
        "n1": {"osm_node_id": 1, "lon": 105.8, "lat": 21.0, "terminal_port": False, "snap_eligible": True},
        "n2": {"osm_node_id": 2, "lon": 105.81, "lat": 21.0, "terminal_port": False, "snap_eligible": True},
        "n3": {"osm_node_id": 3, "lon": 105.82, "lat": 21.0, "terminal_port": False, "snap_eligible": True},
    }
    result = {}
    for way, start, end, seconds in edges:
        key = f"{way}:0:forward"
        result[key] = {
            "way_id": way, "segment_index": 0, "direction": "forward",
            "graph_from": start, "graph_to": end, "length_m": 100,
            "base_time_seconds": seconds, "limit_status": "missing" if way == 11 else "tagged",
        }
    return {
        "profile": profile, "graph_version": "g1", "dataset_version": "d1",
        "evaluated_at": "2026-12-11T00:00:00+07:00", "nodes": nodes,
        "edges": result, "turn_records": [], "strict_coverage_complete": True,
        "unlocated_pending_turn_relations": [], "unsupported_shape_barriers": [], "summary": {},
    }


class CompactGraphTests(unittest.TestCase):
    def test_shared_topology_and_profile_costs(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / "compact"
            builder = CompactGraphBuilder(output)
            builder.ingest(graph("car", [(10, "n1", "n2", 10)]))
            builder.ingest(graph("motorcycle", [(10, "n1", "n2", 7), (11, "n2", "n3", 8)]))
            builder.ingest(graph("walking", [(11, "n2", "n3", 70)]))
            metadata = builder.finalize()
            self.assertEqual(metadata["node_count"], 3)
            self.assertEqual(metadata["edge_count"], 2)
            with CompactGraph(output, verify=True) as compact:
                self.assertEqual(compact.nodes.shape, (3,))
                edge10 = next(index for index in range(2) if compact.edge_id(index).startswith("10:"))
                edge11 = 1 - edge10
                self.assertEqual(int(compact.edges[edge10]["access_mask"]), 0b011)
                self.assertEqual(int(compact.edges[edge11]["access_mask"]), 0b110)
                self.assertAlmostEqual(float(compact.edges[edge10]["time_seconds"][0]), 10)
                self.assertAlmostEqual(float(compact.edges[edge10]["time_seconds"][1]), 7)
                self.assertTrue(np.isnan(compact.edges[edge10]["time_seconds"][2]))
                self.assertEqual(len(compact.profile("motorcycle")["adjacency_edges"]), 2)

    def test_requires_all_profiles(self):
        with tempfile.TemporaryDirectory() as folder:
            builder = CompactGraphBuilder(Path(folder) / "compact")
            builder.ingest(graph("car", [(10, "n1", "n2", 10)]))
            with self.assertRaises(ValueError):
                builder.finalize()
            builder.close()

    def test_backward_edge_round_trip(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / "compact"
            builder = CompactGraphBuilder(output)
            for profile in PROFILES:
                payload = graph(profile, [(10, "n1", "n2", 10)])
                edge = payload["edges"].pop("10:0:forward")
                edge["direction"] = "backward"
                payload["edges"]["10:0:backward"] = edge
                builder.ingest(payload)
            builder.finalize()
            with CompactGraph(output) as compact:
                self.assertEqual(compact.edge_id(0), "10:0:backward")

    def test_compact_router_routes_without_expanding_graph(self):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / "compact"
            builder = CompactGraphBuilder(output)
            builder.ingest(graph("car", [(10, "n1", "n2", 10)]))
            builder.ingest(graph("motorcycle", [(10, "n1", "n2", 7), (11, "n2", "n3", 8)]))
            builder.ingest(graph("walking", [(10, "n1", "n2", 70), (11, "n2", "n3", 70)]))
            builder.finalize()
            with CompactGraph(output) as compact:
                router = CompactRouter(compact, "walking")
                result = router.route_edges([105.8001, 21.0], [105.8199, 21.0], max_snap_m=100)
                self.assertEqual(result["state"], "found")
                self.assertGreater(result["length_m"], 0)
                self.assertIsInstance(router.adj, Mapping)
                del result, router


if __name__ == "__main__":
    unittest.main()
