#!/usr/bin/env python3
"""Build and read a shared, memory-mapped multimodal routing graph."""
from __future__ import annotations

import argparse
import gc
from datetime import datetime, timezone
import gzip
import hashlib
import json
from pathlib import Path
import sqlite3
import sys

import numpy as np

import build_graph as bg
from compare_graph_versions import checked_graph


SCHEMA_VERSION = "hanoi-compact-multimodal-0.1.0"
PROFILES = ("car", "motorcycle", "walking")
PROFILE_INDEX = {name: index for index, name in enumerate(PROFILES)}
NODE_DTYPE = np.dtype([
    ("osm_node_id", "<i8"),
    ("lon", "<f8"),
    ("lat", "<f8"),
    ("terminal_mask", "u1"),
    ("snap_mask", "u1"),
])
EDGE_DTYPE = np.dtype([
    ("way_id", "<i8"),
    ("segment_index", "<i4"),
    ("direction", "i1"),
    ("length_m", "<f4"),
    ("from_node", "<i4", (3,)),
    ("to_node", "<i4", (3,)),
    ("time_seconds", "<f4", (3,)),
    ("access_mask", "u1"),
    ("limit_missing_mask", "u1"),
])


def _json_bytes(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def _sha256_file(path, chunk_size=1024 * 1024):
    digest = hashlib.sha256()
    with Path(path).open("rb") as stream:
        while chunk := stream.read(chunk_size):
            digest.update(chunk)
    return digest.hexdigest()


def _edge_direction(value):
    if value == "forward":
        return 1
    if value in {"backward", "reverse"}:
        return -1
    raise ValueError(f"Unknown edge direction: {value!r}")

# Xây compact graph bằng SQLite tạm thời
class CompactGraphBuilder:
    """Disk-backed union builder; only one expanded source graph is required."""

    def __init__(self, output, source_metadata=None):
        self.output = Path(output)
        self.output.mkdir(parents=True, exist_ok=False)
        self.database_path = self.output / ".compact-build.sqlite"
        self.db = sqlite3.connect(self.database_path)
        self.db.executescript("""
            PRAGMA journal_mode=OFF;
            PRAGMA synchronous=OFF;
            PRAGMA temp_store=FILE;
            CREATE TABLE nodes (
              node_key TEXT PRIMARY KEY, osm_node_id INTEGER NOT NULL,
              lon REAL NOT NULL, lat REAL NOT NULL, idx INTEGER
            ) WITHOUT ROWID;
            CREATE TABLE node_profiles (
              node_key TEXT NOT NULL, profile INTEGER NOT NULL,
              terminal INTEGER NOT NULL, snap INTEGER NOT NULL,
              PRIMARY KEY (node_key, profile)
            ) WITHOUT ROWID;
            CREATE TABLE edges (
              edge_key TEXT PRIMARY KEY, way_id INTEGER NOT NULL,
              segment_index INTEGER NOT NULL, direction INTEGER NOT NULL,
              length_m REAL NOT NULL, idx INTEGER
            ) WITHOUT ROWID;
            CREATE TABLE edge_profiles (
              edge_key TEXT NOT NULL, profile INTEGER NOT NULL,
              from_key TEXT NOT NULL, to_key TEXT NOT NULL,
              time_seconds REAL, limit_missing INTEGER NOT NULL,
              PRIMARY KEY (edge_key, profile)
            ) WITHOUT ROWID;
            CREATE TABLE profile_metadata (
              profile INTEGER PRIMARY KEY, payload TEXT NOT NULL
            );
        """)
        self.source_metadata = source_metadata or {}
        self.ingested = set()

    def close(self):
        if self.db is not None:
            self.db.close()
            self.db = None

    def ingest(self, graph):
        profile = graph.get("profile")
        if profile not in PROFILE_INDEX or profile in self.ingested:
            raise ValueError("Profile missing, invalid or already ingested")
        p = PROFILE_INDEX[profile]
        nodes = graph.get("nodes", {})
        edges = graph.get("edges", {})
        self.db.executemany(
            "INSERT OR IGNORE INTO nodes(node_key,osm_node_id,lon,lat) VALUES(?,?,?,?)",
            ((key, int(node["osm_node_id"]), float(node["lon"]), float(node["lat"])) for key, node in nodes.items()),
        )
        self.db.executemany(
            "INSERT INTO node_profiles(node_key,profile,terminal,snap) VALUES(?,?,?,?)",
            ((key, p, int(bool(node.get("terminal_port"))), int(bool(node.get("snap_eligible", True)))) for key, node in nodes.items()),
        )
        self.db.executemany(
            "INSERT OR IGNORE INTO edges(edge_key,way_id,segment_index,direction,length_m) VALUES(?,?,?,?,?)",
            ((key, int(edge["way_id"]), int(edge["segment_index"]), _edge_direction(edge["direction"]), float(edge["length_m"])) for key, edge in edges.items()),
        )
        self.db.executemany(
            "INSERT INTO edge_profiles(edge_key,profile,from_key,to_key,time_seconds,limit_missing) VALUES(?,?,?,?,?,?)",
            ((key, p, edge["graph_from"], edge["graph_to"], edge.get("base_time_seconds"), int(edge.get("limit_status") == "missing")) for key, edge in edges.items()),
        )
        payload = {
            "profile": profile,
            "graph_version": graph.get("graph_version"),
            "dataset_version": graph.get("dataset_version"),
            "evaluated_at": graph.get("evaluated_at"),
            "strict_coverage_complete": bool(graph.get("strict_coverage_complete")),
            "unlocated_pending_turn_relations": graph.get("unlocated_pending_turn_relations", []),
            "unsupported_shape_barriers": graph.get("unsupported_shape_barriers", []),
            "summary": graph.get("summary", {}),
            "turn_records": graph.get("turn_records", []),
        }
        self.db.execute("INSERT INTO profile_metadata(profile,payload) VALUES(?,?)", (p, json.dumps(payload, ensure_ascii=False, allow_nan=False)))
        self.db.commit()
        self.ingested.add(profile)

    def _assign_indexes(self, table):
        updates = []
        for index, (key,) in enumerate(self.db.execute(f"SELECT {table[:-1]}_key FROM {table} ORDER BY {table[:-1]}_key")):
            updates.append((index, key))
            if len(updates) == 50_000:
                self.db.executemany(f"UPDATE {table} SET idx=? WHERE {table[:-1]}_key=?", updates)
                updates.clear()
        if updates:
            self.db.executemany(f"UPDATE {table} SET idx=? WHERE {table[:-1]}_key=?", updates)
        self.db.commit()

    @staticmethod
    def _components(node_count, starts, ends):
        parent = np.arange(node_count, dtype=np.int32)
        rank = np.zeros(node_count, dtype=np.uint8)

        def find(value):
            value = int(value)
            while parent[value] != value:
                parent[value] = parent[parent[value]]
                value = int(parent[value])
            return value

        for left, right in zip(starts, ends):
            a, b = find(left), find(right)
            if a == b:
                continue
            if rank[a] < rank[b]:
                a, b = b, a
            parent[b] = a
            if rank[a] == rank[b]:
                rank[a] += 1
        for index in range(node_count):
            parent[index] = find(index)
        _, labels = np.unique(parent, return_inverse=True)
        return labels.astype(np.int32, copy=False)

    def finalize(self):
        if self.ingested != set(PROFILES):
            raise ValueError(f"All profiles are required; received {sorted(self.ingested)}")
        self._assign_indexes("nodes")
        self._assign_indexes("edges")
        node_count = self.db.execute("SELECT COUNT(*) FROM nodes").fetchone()[0]
        edge_count = self.db.execute("SELECT COUNT(*) FROM edges").fetchone()[0]
        nodes = np.lib.format.open_memmap(self.output / "nodes.npy", mode="w+", dtype=NODE_DTYPE, shape=(node_count,))
        nodes["terminal_mask"] = 0
        nodes["snap_mask"] = 0
        for key, osm, lon, lat, index in self.db.execute("SELECT node_key,osm_node_id,lon,lat,idx FROM nodes ORDER BY idx"):
            nodes[index] = (osm, lon, lat, 0, 0)
        for index, profile, terminal, snap in self.db.execute("SELECT n.idx,p.profile,p.terminal,p.snap FROM node_profiles p JOIN nodes n ON n.node_key=p.node_key"):
            bit = 1 << profile
            if terminal:
                nodes["terminal_mask"][index] |= bit
            if snap:
                nodes["snap_mask"][index] |= bit
        nodes.flush()

        edges = np.lib.format.open_memmap(self.output / "edges.npy", mode="w+", dtype=EDGE_DTYPE, shape=(edge_count,))
        edges["from_node"] = -1
        edges["to_node"] = -1
        edges["time_seconds"] = np.nan
        edges["access_mask"] = 0
        edges["limit_missing_mask"] = 0
        for key, way, segment, direction, length, index in self.db.execute("SELECT edge_key,way_id,segment_index,direction,length_m,idx FROM edges ORDER BY idx"):
            edges[index]["way_id"] = way
            edges[index]["segment_index"] = segment
            edges[index]["direction"] = direction
            edges[index]["length_m"] = length
        query = """SELECT e.idx,p.profile,nf.idx,nt.idx,p.time_seconds,p.limit_missing
                   FROM edge_profiles p JOIN edges e ON e.edge_key=p.edge_key
                   JOIN nodes nf ON nf.node_key=p.from_key JOIN nodes nt ON nt.node_key=p.to_key"""
        for edge_index, profile, source, target, seconds, missing in self.db.execute(query):
            bit = 1 << profile
            edges["from_node"][edge_index, profile] = source
            edges["to_node"][edge_index, profile] = target
            edges["time_seconds"][edge_index, profile] = np.nan if seconds is None else seconds
            edges["access_mask"][edge_index] |= bit
            if missing:
                edges["limit_missing_mask"][edge_index] |= bit
        edges.flush()

        profile_meta = {}
        for profile_index, raw in self.db.execute("SELECT profile,payload FROM profile_metadata ORDER BY profile"):
            profile = PROFILES[profile_index]
            payload = json.loads(raw)
            records = payload.pop("turn_records")
            with gzip.open(self.output / f"turn-records-{profile}.json.gz", "wt", encoding="utf-8", newline="") as stream:
                json.dump(records, stream, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
            profile_meta[profile] = payload

        for profile, profile_index in PROFILE_INDEX.items():
            mask = (edges["access_mask"] & (1 << profile_index)) != 0
            selected = np.flatnonzero(mask).astype(np.int32)
            starts = edges["from_node"][selected, profile_index]
            ends = edges["to_node"][selected, profile_index]
            order = np.argsort(starts, kind="stable")
            adjacency_edges = selected[order]
            counts = np.bincount(starts[order], minlength=node_count)
            offsets = np.empty(node_count + 1, dtype=np.int64)
            offsets[0] = 0
            np.cumsum(counts, out=offsets[1:])
            np.save(self.output / f"adjacency-{profile}-offsets.npy", offsets)
            np.save(self.output / f"adjacency-{profile}-edges.npy", adjacency_edges)
            distance_components = self._components(node_count, starts, ends)
            np.save(self.output / f"components-{profile}-distance.npy", distance_components)
            timed = ~np.isnan(edges["time_seconds"][selected, profile_index])
            if bool(np.all(timed)):
                time_components = distance_components
            else:
                time_components = self._components(node_count, starts[timed], ends[timed])
            np.save(self.output / f"components-{profile}-time.npy", time_components)

        del nodes, edges
        files = sorted(path for path in self.output.iterdir() if path.name != self.database_path.name)
        metadata = {
            "schema_version": SCHEMA_VERSION,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "profiles": list(PROFILES),
            "node_count": node_count,
            "edge_count": edge_count,
            "source": self.source_metadata,
            "profile_metadata": profile_meta,
            "files": {path.name: {"bytes": path.stat().st_size, "sha256": _sha256_file(path)} for path in files},
        }
        (self.output / "metadata.json").write_bytes(_json_bytes(metadata))
        self.close()
        self.database_path.unlink(missing_ok=True)
        return metadata


class CompactGraph:
    """Read-only memory-mapped shared topology."""

    def __init__(self, directory, verify=False):
        self.directory = Path(directory)
        self.metadata = json.loads((self.directory / "metadata.json").read_text(encoding="utf-8"))
        if self.metadata.get("schema_version") != SCHEMA_VERSION:
            raise ValueError("Unsupported compact graph schema")
        if verify:
            for name, expected in self.metadata["files"].items():
                path = self.directory / name
                if path.stat().st_size != expected["bytes"] or _sha256_file(path) != expected["sha256"]:
                    raise ValueError(f"Compact graph file failed verification: {name}")
        self.nodes = np.load(self.directory / "nodes.npy", mmap_mode="r")
        self.edges = np.load(self.directory / "edges.npy", mmap_mode="r")
        self._profiles = {}

    def profile(self, name):
        if name not in PROFILE_INDEX:
            raise KeyError(name)
        if name not in self._profiles:
            index = PROFILE_INDEX[name]
            with gzip.open(self.directory / f"turn-records-{name}.json.gz", "rt", encoding="utf-8") as stream:
                turn_records = json.load(stream)
            self._profiles[name] = {
                "name": name,
                "index": index,
                "bit": 1 << index,
                "metadata": self.metadata["profile_metadata"][name],
                "turn_records": turn_records,
                "adjacency_offsets": np.load(self.directory / f"adjacency-{name}-offsets.npy", mmap_mode="r"),
                "adjacency_edges": np.load(self.directory / f"adjacency-{name}-edges.npy", mmap_mode="r"),
                "distance_components": np.load(self.directory / f"components-{name}-distance.npy", mmap_mode="r"),
                "time_components": np.load(self.directory / f"components-{name}-time.npy", mmap_mode="r"),
            }
        return self._profiles[name]

    def edge_id(self, index):
        edge = self.edges[int(index)]
        direction = "forward" if int(edge["direction"]) == 1 else "backward"
        return f'{int(edge["way_id"])}:{int(edge["segment_index"])}:{direction}'

    def close(self):
        """Release mmap handles immediately (important on Windows)."""
        self._profiles.clear()
        self.nodes = None
        self.edges = None
        gc.collect()

    def __enter__(self):
        return self

    def __exit__(self, _exc_type, _exc, _traceback):
        self.close()


def convert(source, output):
    source, output = Path(source), Path(output)
    meta = bg.read_json(source / "metadata.json")
    if meta.get("status") != "completed":
        raise ValueError("Source graph is incomplete")
    builder = CompactGraphBuilder(output, {
        "graph_version": meta.get("graph_version"),
        "dataset_version": meta.get("dataset_version"),
        "raw_sha256": meta.get("raw_sha256"),
    })
    try:
        for profile in PROFILES:
            print(f"Loading {profile} source graph...", flush=True)
            graph = checked_graph(source, meta, profile)
            builder.ingest(graph)
            del graph
            gc.collect()
        return builder.finalize()
    except Exception:
        builder.close()
        raise


def main():
    parser = argparse.ArgumentParser(description="Convert three JSON graphs to one compact multimodal graph")
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        metadata = convert(args.source, args.output)
        print(f"Compact graph: {args.output.resolve()}")
        print(f"Nodes: {metadata['node_count']}; edges: {metadata['edge_count']}")
        return 0
    except (OSError, ValueError, KeyError, TypeError, sqlite3.Error) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
