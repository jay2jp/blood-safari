# Flattens the 1024 app icon onto an opaque background (App Store icons may not have alpha).
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGBA')
bg = Image.new('RGB', im.size, (191, 230, 255))
bg.paste(im, mask=im.split()[3])
bg.save(dst, 'PNG')
print(dst, bg.mode, bg.size)
