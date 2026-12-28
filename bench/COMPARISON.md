# Historical measurements before 0.10.0

These figures describe the tuning run on 2026-12-28 before release packaging. They compare two successive Blood implementations. Both used Blood 0.0.25, Node 24.21.0 and local Wrangler 4.124.0 on the same virtualized Linux host. The five documents were a short page, a long text, a catalog, a script-heavy page and a large catalog. Values are sums of per-page medians.

| Direct Markdown    | Earlier build | Tuned build |
| ------------------ | ------------: | ----------: |
| Native             |       8.80 ms |     5.44 ms |
| Local Wrangler     |      41.52 ms |    28.61 ms |
| Native allocations |        14,708 |       4,974 |

A separate paired run measured full extraction time down 7.32% natively and 6.63% in local Wrangler. Startup with a first parse moved from 25.14 to 26.32 ms in one run and varied in direction across repetitions. The tuned Wasm file was 756,618 bytes. Its size predates the separation of the native library and Wasm interface.

These results describe a specific workload on a shared host. They do not predict production Worker startup, latency or memory. The release tree keeps the [native and Wrangler benchmark](README.md) for repeatable measurements.
