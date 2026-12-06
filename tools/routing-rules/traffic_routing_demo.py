#!/usr/bin/env python3
"""Reproducible baseline-versus-congestion demo on a pinned routing graph."""

import argparse
import csv
from datetime import datetime, timezone
import json
from pathlib import Path
import sys

import build_graph as bg
from compare_graph_versions import checked_graph
from experimental_router import Router
from traffic_overlay import TrafficOverlay


DEFAULT_START = [105.813533, 20.998173]
DEFAULT_END = [105.841535, 21.005882]


def parse_point(value):
    try:
        point = [float(part) for part in value.split(",")]
    except (AttributeError, ValueError):
        raise ValueError("Tọa độ phải có dạng longitude,latitude") from None
    if len(point) != 2:
        raise ValueError("Tọa độ phải có dạng longitude,latitude")
    return point


def edge_line(graph, edge_id):
    edge = graph["edges"][edge_id]
    start = graph["nodes"][edge["graph_from"]]
    end = graph["nodes"][edge["graph_to"]]
    return [[start["lon"], start["lat"]], [end["lon"], end["lat"]]]


def traffic_document(coordinates, multiplier, width):
    return {
        "type": "FeatureCollection",
        "data_mode": "synthetic_demo",
        "features": [{
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": coordinates},
            "properties": {
                "event_id": "DEMO-TRAFFIC-01",
                "title": "Đoạn tắc nghẽn giả lập phục vụ kiểm thử",
                "corridor_width_m": width,
                "direction": "both",
                "time_multiplier": multiplier,
                "severity": "severe",
                "profiles": ["car"],
            },
        }],
    }


def source_edge_ids(route):
    partials = route.get("partial_edges", {})
    return [partials.get(edge_id, {}).get("source_edge_id", edge_id) for edge_id in route.get("edge_ids", [])]


def find_demonstrable_event(graph, router, baseline, multiplier, width, mode):
    candidates = []
    seen = set()
    for edge_id in source_edge_ids(baseline):
        if edge_id in graph["edges"] and edge_id not in seen:
            seen.add(edge_id)
            candidates.append(edge_id)

    # Prefer the middle of the route, where an alternative is more likely to exist.
    middle = len(candidates) // 2
    candidates = [
        edge_id
        for _, edge_id in sorted(
            enumerate(candidates), key=lambda item: abs(item[0] - middle)
        )
    ]

    fallback = None
    for edge_id in candidates[:80]:
        document = traffic_document(edge_line(graph, edge_id), multiplier, width)
        overlay = TrafficOverlay(document, graph.get("evaluated_at"))
        overlay_result = overlay.for_graph(graph)
        congested = router.route_edges(
            baseline["requested_start"],
            baseline["requested_end"],
            "time",
            mode,
            300,
            edge_time_multipliers=overlay_result["edge_time_multipliers"],
        )
        if congested.get("state") != "found":
            continue
        candidate = (edge_id, document, overlay_result, congested)
        fallback = fallback or candidate
        if source_edge_ids(congested) != source_edge_ids(baseline):
            return candidate
    if fallback:
        return fallback
    raise ValueError("Không tìm được cạnh baseline phù hợp để tạo sự kiện demo")


def build_demo(graph_dir, start, end, multiplier, width):
    metadata = bg.read_json(graph_dir / "metadata.json")
    if metadata.get("status") != "completed":
        raise ValueError("Graph chưa hoàn tất")
    graph = checked_graph(graph_dir, metadata, "car")
    router = Router(graph)
    mode = "strict" if graph["strict_coverage_complete"] else "diagnostic"
    baseline = router.route_edges(start, end, "time", mode, 300)
    if baseline.get("state") != "found":
        raise ValueError(f"Baseline không tìm thấy tuyến: {baseline.get('state')}")

    event_edge_id, document, overlay, congested = find_demonstrable_event(
        graph, router, baseline, multiplier, width, mode,
    )
    baseline_edges = source_edge_ids(baseline)
    congested_edges = source_edge_ids(congested)
    summary = {
        "graph_version": metadata["graph_version"],
        "profile": "car",
        "weight": "time",
        "mode": mode,
        "same_start_end": baseline["requested_start"] == congested["requested_start"]
        and baseline["requested_end"] == congested["requested_end"],
        "start": baseline["requested_start"],
        "end": baseline["requested_end"],
        "traffic_event_edge_id": event_edge_id,
        "traffic_multiplier": multiplier,
        "matched_edge_count": len(overlay["edge_time_multipliers"]),
        "route_changed": baseline_edges != congested_edges,
        "baseline": {
            "length_m": baseline["length_m"],
            "time_seconds": baseline["base_time_seconds"],
            "edge_count": len(baseline_edges),
        },
        "with_traffic": {
            "length_m": congested["length_m"],
            "time_seconds": congested["base_time_seconds"],
            "edge_count": len(congested_edges),
            "uses_penalized_edge": bool(congested.get("traffic_multiplier_edges")),
        },
        "delta": {
            "length_m": congested["length_m"] - baseline["length_m"],
            "time_seconds": congested["base_time_seconds"] - baseline["base_time_seconds"],
        },
    }
    return metadata, baseline, congested, document, overlay, summary


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--graph", type=Path, required=True)
    parser.add_argument("--start", default=",".join(map(str, DEFAULT_START)))
    parser.add_argument("--end", default=",".join(map(str, DEFAULT_END)))
    parser.add_argument("--multiplier", type=float, default=8.0)
    parser.add_argument("--width", type=float, default=15.0)
    parser.add_argument("--output", type=Path, default=Path("data/traffic-routing-demo"))
    args = parser.parse_args()
    try:
        if not 1.05 <= args.multiplier <= 10:
            raise ValueError("Hệ số phải từ 1,05 đến 10")
        if not 5 <= args.width <= 200:
            raise ValueError("Độ rộng hành lang phải từ 5 đến 200 m")
        result = build_demo(
            args.graph,
            parse_point(args.start),
            parse_point(args.end),
            args.multiplier,
            args.width,
        )
        _, baseline, congested, event, overlay, summary = result
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        run = args.output / stamp
        run.mkdir(parents=True)
        bg.write_json(run / "baseline.json", baseline)
        bg.write_json(run / "with-traffic.json", congested)
        bg.write_json(run / "traffic-event.synthetic.geojson", event)
        bg.write_json(run / "traffic-overlay.json", overlay)
        bg.write_json(run / "comparison.json", summary)
        with (run / "comparison.csv").open("w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=[
                "same_start_end", "route_changed", "matched_edge_count",
                "baseline_length_m", "baseline_time_seconds",
                "traffic_length_m", "traffic_time_seconds",
                "delta_length_m", "delta_time_seconds",
            ])
            writer.writeheader()
            writer.writerow({
                "same_start_end": summary["same_start_end"],
                "route_changed": summary["route_changed"],
                "matched_edge_count": summary["matched_edge_count"],
                "baseline_length_m": summary["baseline"]["length_m"],
                "baseline_time_seconds": summary["baseline"]["time_seconds"],
                "traffic_length_m": summary["with_traffic"]["length_m"],
                "traffic_time_seconds": summary["with_traffic"]["time_seconds"],
                "delta_length_m": summary["delta"]["length_m"],
                "delta_time_seconds": summary["delta"]["time_seconds"],
            })
        if baseline.get("route"):
            bg.write_json(run / "baseline.geojson", baseline["route"])
        if congested.get("route"):
            bg.write_json(run / "with-traffic.geojson", congested["route"])
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        print("Output:", run.resolve())
        return 0
    except (OSError, ValueError, KeyError, TypeError) as error:
        print("ERROR:", error, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
