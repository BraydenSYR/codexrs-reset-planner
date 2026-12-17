from pathlib import Path
import sys, subprocess
root = Path(__file__).resolve().parents[1]
def read(file): return (root/'web'/file).read_text()
def bundle(demo=False):
    text = read('frame.html').replace('/*STYLES*/',read('style.css'))
    names = ['sky.js','engine.js','chart.js']+(['demo.js'] if demo else [])+['ui.js']
    parts=[]
    for name in names:
        script=read(name)
        subprocess.run(['node','--check',str(root/'web'/name)],check=True)
        assert '</script' not in script.lower()
        parts.append('<script>\n'+script+'\n</script>')
    asset = text.replace('<!--SCRIPTS-->','\n'.join(parts))
    out=root/('dist/reset-planner-preview.html' if demo else 'assets/planner.html')
    out.parent.mkdir(parents=True,exist_ok=True);out.write_text(asset);print(out.name, out.stat().st_size)
if __name__=='__main__':
    bundle()
    if '--preview' in sys.argv:bundle(True)
