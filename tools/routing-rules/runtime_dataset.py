"""Lazy graph dataset for the application routing service.

The inspection Dataset intentionally loads every profile and computes component
membership. That is useful for audits, but too expensive for a city-wide web
runtime. This dataset verifies the snapshot once and loads profiles on demand.
"""
import hashlib
import threading
from pathlib import Path

import build_graph as bg
from compare_graph_versions import checked_graph


PROFILES = {"car", "motorcycle", "walking"}


class LazyGraphs:
    def __init__(self, run, meta):
        self.run = Path(run)
        self.meta = meta
        self.loaded = {}
        self.lock = threading.Lock()

    def __contains__(self, profile):
        return profile in PROFILES

    def __getitem__(self, profile):
        if profile not in PROFILES:
            raise KeyError(profile)
        if profile not in self.loaded:
            with self.lock:
                if profile not in self.loaded:
                    print(f"Đang nạp graph {profile}...", flush=True)
                    self.loaded[profile] = checked_graph(self.run, self.meta, profile)
                    print(f"Đã nạp graph {profile}.", flush=True)
        return self.loaded[profile]

    def __iter__(self):
        return iter(PROFILES)

    def unload(self, profile):
        """Release a profile after its Router is no longer serving requests."""
        with self.lock:
            return self.loaded.pop(profile, None)


class RuntimeDataset:
    def __init__(self, graph_run, snapshot):
        self.run = Path(graph_run)
        self.meta = bg.read_json(self.run / "metadata.json")
        if self.meta.get("status") != "completed":
            raise ValueError("Graph chưa hoàn tất")
        snapshot = Path(snapshot)
        snapshot_meta = bg.read_json(snapshot / "metadata.json")
        raw = snapshot / "osm-raw.json"
        if snapshot_meta.get("dataset_version") != self.meta.get("dataset_version"):
            raise ValueError("Snapshot không khớp graph")
        if hashlib.sha256(raw.read_bytes()).hexdigest() != self.meta.get("raw_sha256"):
            raise ValueError("Hash snapshot không khớp graph")
        self.graphs = LazyGraphs(self.run, self.meta)
        self.runtime_mode = True

    def info(self, profile, weight="distance", kind="wcc"):
        if profile not in PROFILES or weight not in {"distance", "time"} or kind not in {"wcc", "scc"}:
            raise ValueError("Bộ lọc không hợp lệ")
        graph = self.graphs[profile]
        return {
            "graph_version": self.meta["graph_version"],
            "profile": profile,
            "weight": weight,
            "kind": kind,
            "summary": graph["summary"],
            "runtime_mode": True,
            "components": [],
            "component_count": None,
            "pending": [],
            "note": "Runtime mode không tính lại component membership khi khởi động",
        }

    def viewport(self, *args, **kwargs):
        raise ValueError("Viewport kiểm tra graph không khả dụng trong runtime mode")

    def detail(self, profile, edge_id):
        graph = self.graphs[profile]
        if edge_id not in graph["edges"]:
            raise KeyError("Không có cạnh")
        edge = graph["edges"][edge_id]
        return {**edge, "osm_url": f"https://www.openstreetmap.org/way/{edge['way_id']}"}
