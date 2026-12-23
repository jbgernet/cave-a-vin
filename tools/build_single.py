"""Assemble index.html + style.css + app.js en un seul fichier HTML (version Claude / artifact).
Usage : python3 tools/build_single.py sortie.html [donnees_demo.json]"""
import json, pathlib, sys
root = pathlib.Path(__file__).resolve().parent.parent
html = (root / "index.html").read_text(encoding="utf-8")
css = (root / "style.css").read_text(encoding="utf-8")
cj = (root / "countries.js").read_text(encoding="utf-8")
js = (root / "app.js").read_text(encoding="utf-8").replace("</script", "<\\/script")
demo = ""
if len(sys.argv) > 2:
    demo = "<script>window.CAVE_DEMO=" + json.dumps(json.loads(pathlib.Path(sys.argv[2]).read_text(encoding="utf-8")), ensure_ascii=False) + ";</script>\n"
html = html.replace('<link rel="stylesheet" href="style.css">', "<style>\n" + css + "\n</style>")
import re
html = re.sub(r'<link rel="(icon|apple-touch-icon|manifest)"[^>]*>\n', "", html)
html = html.replace('<script src="config.js"></script>\n<script src="countries.js"></script>\n<script src="app.js"></script>', demo + "<script>\n" + cj + "</script>\n<script>\n" + js + "\n</script>")
pathlib.Path(sys.argv[1]).write_text(html, encoding="utf-8")
