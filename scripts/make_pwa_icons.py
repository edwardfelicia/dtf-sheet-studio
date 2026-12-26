#!/usr/bin/env python3
"""Generate 180/192/512 px DTF Layout PWA icons using Python's standard library.
The illustration is a simplified raster version of the MIT-licensed icon.svg.
No external fonts, network access or image-processing dependencies required.
"""
from pathlib import Path
import struct
import zlib
import math


def rounded_box(x, y, left, top, right, bottom, radius):
    dx = max(left + radius - x, 0, x - (right - radius))
    dy = max(top + radius - y, 0, y - (bottom - radius))
    return dx * dx + dy * dy <= radius * radius


def segment_distance(x, y, x1, y1, x2, y2):
    dx, dy = x2 - x1, y2 - y1
    t = max(0, min(1, ((x-x1)*dx+(y-y1)*dy)/(dx*dx+dy*dy)))
    return math.hypot(x - (x1 + t*dx), y - (y1 + t*dy))


def grid(x, y):
    # Four sides and inner dividing lines, matching the original SVG.
    lines = [
        (137,128,375,128,23),(137,384,375,384,23),
        (137,128,137,384,23),(375,128,375,384,23),
        (137,212,375,212,19),(137,297,375,297,19),
        (216,128,216,384,19),(296,128,296,384,19)
    ]
    return any(segment_distance(x,y,*line[:4]) <= line[4]/2 for line in lines)


def pixel(x,y):
    # Fixed dark background (no alpha) for iPhone and Android launcher icons.
    color = (16,24,39)
    if rounded_box(x,y,62,62,450,450,74):
        t = min(1,max(0,((x+y)/1024)))
        color = (
            round(121*(1-t)+40*t),
            round(101*(1-t)+189*t),
            round(244*(1-t)+159*t)
        )
    if 120 < x < 391 and 110 < y < 401 and grid(x,y):
        color = (255,255,255)
    if segment_distance(x,y,354,345,379,369) < 10 or segment_distance(x,y,379,369,424,314) < 10:
        color = (16,47,50)
    return color


def chunk(name,data):
    return (struct.pack('>I',len(data)) + name + data +
            struct.pack('>I',zlib.crc32(name+data)&0xffffffff))


def write_icon(size, filename):
    # PNG truecolor, no transparency.
    rows = bytearray()
    factor = 512/size
    for y in range(size):
        rows.append(0)  # PNG filter 0
        for x in range(size):
            sx=(x+.5)*factor
            sy=(y+.5)*factor
            rows.extend(pixel(sx,sy))
    ihdr = struct.pack('>IIBBBBB',size,size,8,2,0,0,0)
    payload = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR',ihdr) +
               chunk(b'IDAT',zlib.compress(bytes(rows),9)) +
               chunk(b'IEND',b''))
    Path(filename).write_bytes(payload)
    print(f'Created {filename} ({size}x{size}, {len(payload)} bytes)')


if __name__ == '__main__':
    for size in (180,192,512):
        write_icon(size, f'icon-{size}.png')
