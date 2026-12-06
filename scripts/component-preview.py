"""Export the shared browser components as a static preview using the shop asset version."""
import json
import shutil
import sys
from pathlib import Path

repo=Path(__file__).resolve().parents[1]
output=Path(sys.argv[1]).resolve()
version=str(json.loads((repo/"shop/assets.json").read_text())["version"])
ui=output/"v"/version/"ui"
ui.mkdir(parents=True,exist_ok=True)
for name in ["components.js","capture.js","qr.js","icons.js","framework.css","shop.css"]:
    shutil.copyfile(repo/"public"/name,ui/name)
shutil.copyfile(repo/"examples/components/preview.js",ui/"preview.js")
(output/"index.html").write_text((repo/"examples/components/index.html").read_text().replace("__VERSION__",version))
(output/"ui").mkdir(exist_ok=True)
shutil.copyfile(repo/"public/icon.svg",output/"ui/icon.svg")
shutil.copytree(repo/"public/img",output/"img",dirs_exist_ok=True)
shutil.copytree(repo/"public/demo",output/"ui/demo",dirs_exist_ok=True)
shutil.copyfile(repo/"docs/qr-license.txt",output/"qr-license.txt")
