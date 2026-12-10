# Compact multimodal routing graph

## Goal

Replace the three expanded Python/JSON graphs with one immutable topology that
can serve car, motorcycle and walking requests at the same time. The runtime
must not create a Python dictionary for every node and directed edge.

The existing reviewed access, direction, barrier, speed and turn decisions
remain authoritative. This change only replaces their storage and runtime
representation.

## Why the current representation is large

Each compressed graph is only 88–109 MB on disk, but it expands into hundreds
of thousands of nested dictionaries and strings. `Router` then duplicates the
same information in adjacency sets, endpoint sets, spatial indexes and weak
component maps. A single full-Hanoi profile therefore occupies several GB.

## Shared format

`compact_graph.py` writes a directory containing:

- `nodes.npy`: one row per unique graph node; coordinates and per-profile
  terminal/snap masks.
- `edges.npy`: one row per unique `(way, segment, direction)`; shared length,
  per-profile endpoint indexes, per-profile time costs and access masks.
- `adjacency-<profile>-offsets.npy` and `adjacency-<profile>-edges.npy`: CSR
  adjacency without Python lists.
- `components-<profile>-distance.npy` and `components-<profile>-time.npy`:
  weak-component labels used for the cheap no-route guard.
- `turn-records-<profile>.json.gz`: the already-reviewed turn records. These
  stay separate because restrictions can differ by vehicle.
- `metadata.json`: schema version, counts, hashes and source graph identity.

All `.npy` files are loaded with `numpy.load(..., mmap_mode="r")`. The operating
system pages in only the portions touched by a request, and the three profiles
share the same node/edge topology arrays.

## Profile encoding

| Bit | Profile |
| ---: | --- |
| 0 | car |
| 1 | motorcycle |
| 2 | walking |

An edge is usable when its access bit is set. Its start/end node and time cost
are selected from the corresponding profile column. `NaN` time means the edge
is distance-only for that profile.

## Build pipeline

The converter ingests one expanded profile at a time into a temporary SQLite
database. SQLite performs the union on disk, allowing the previous graph to be
released before the next profile is read. Finalization streams the union into
memory-mapped arrays, builds CSR adjacency/component arrays and then removes
the temporary database.

## Migration phases

1. Produce and validate the shared binary format against toy and full-Hanoi
   graphs.
2. Add a compact router that returns the same states, costs, attachments and
   turn-rule decisions as the current router.
3. Adapt flood and traffic overlays to vectorized edge arrays.
4. Switch runtime startup to the compact dataset, while retaining the old JSON
   reader as a rollback path for one release.
5. Compare representative routes for all three profiles before removing the
   old runtime.

The migration is complete only when route equivalence tests pass and measured
startup/RAM figures are recorded. Merely producing smaller files is not enough.

## Full-Hanoi build measured on 2026-12-11

Source `graph-ef713407364bb835` was converted successfully:

- 1,046,120 shared nodes;
- 2,255,937 union edges;
- 1,769,331 edges shared by all three profiles;
- 214.84 MiB total, including all profile CSR/component indexes;
- all file hashes verified in 0.63 seconds;
- profile adjacency counts: car 1,781,526, motorcycle 1,871,871 and walking
  2,240,062.

Build it with `npm run graph:compact`. The generated dataset is intentionally
ignored by Git and can be reproduced from the reviewed source graph.

The application now starts the shared runtime with `npm run dev`. Use
`npm run dev:legacy` only as a temporary rollback to the one-profile-at-a-time
JSON runtime.
