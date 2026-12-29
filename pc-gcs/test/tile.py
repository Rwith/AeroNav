import sys
from PIL import Image, ImageDraw
im = Image.new('RGB', (256, 256), '#26331f'); d = ImageDraw.Draw(im)
for i, (p, c) in enumerate([([(0, 0), (120, 0), (90, 130), (0, 110)], '#2c3b24'), ([(120, 0), (256, 0), (256, 90), (95, 128)], '#31402a'), ([(0, 112), (90, 132), (110, 256), (0, 256)], '#223019'), ([(92, 132), (256, 92), (256, 256), (112, 256)], '#2a3820')]): d.polygon(p, fill=c)
d.line([(0, 200), (256, 170)], fill='#4a4a40', width=4)
im.save(sys.argv[1])
