import pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.compute as pc, os, sys, pyarrow.parquet as pq
from urllib.parse import urlparse
px = urlparse(os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy"))
s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", proxy_options={"scheme": "http", "host": px.hostname, "port": px.port})
CLAT, CLON, D = -26.1075, 28.0531, 0.0075
F = lambda k: pc.field(("bbox", k))
flt = (F("xmin") < CLON + D) & (F("xmax") > CLON - D) & (F("ymin") < CLAT + D) & (F("ymax") > CLAT - D)
d = ds.dataset("overturemaps-us-west-2/release/2026-11-18.0/theme=transportation/type=segment/", filesystem=s3, format="parquet")
t = d.to_table(filter=flt & (pc.field("subtype") == "road"), columns=["geometry", "class", "names"])
print("roads", t.num_rows, file=sys.stderr); pq.write_table(t, "sandton_roads.parquet")
