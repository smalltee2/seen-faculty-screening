#!/usr/bin/env python3
"""Builds the lecturers' PDF manual for the page "ตรวจสอบคุณสมบัติของฉัน":
docs/manual/me/คู่มือ-ตรวจสอบคุณสมบัติของฉัน.pdf

Screenshots and their marker positions come from scripts/manual/ppt-shots.mjs:
    SET=me SHOTS_OUT=docs/manual/me/shots node scripts/manual/ppt-shots.mjs
Numbered markers are drawn over the pictures in HTML (positions from *.json);
the page is printed to PDF with headless Google Chrome. Font: Sarabun (OFL).

Run:  python3 scripts/manual/build-me-pdf.py
"""
from __future__ import annotations

import html
import json
import logging
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONFIG = {
    'shots': ROOT / 'docs/manual/me/shots',
    'html': ROOT / 'docs/manual/me/manual-me.html',
    'pdf': ROOT / 'docs/manual/me/คู่มือ-ตรวจสอบคุณสมบัติของฉัน.pdf',
    'fonts': ROOT / 'docs/manual/fonts',
    'chrome': '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'site': 'https://seen-education-service.pages.dev/sfs_webapp',
    'backup': 'https://smalltee2.github.io/seen-faculty-screening/sfs_webapp.html',
    'edition': 'ฉบับวันที่ 21 ธันวาคม 2569',
}
log = logging.getLogger('build-me-pdf')
esc = html.escape


def figure(name: str, alt: str, legend: list[tuple[str, str]] | None = None, *, width: str = '100%') -> str:
    """A screenshot with numbered markers at the positions saved by ppt-shots.mjs, then its legend."""
    meta_path = CONFIG['shots'] / f'{name}.json'
    meta = json.loads(meta_path.read_text()) if meta_path.exists() else {'width': 1, 'height': 1, 'marks': []}
    badges = []
    for m in meta['marks']:
        if m.get('missing'):
            raise SystemExit(f'marker {m["n"]} not found on {name}; fix ppt-shots.mjs (SET=me)')
        # Just left of the element, so the badge does not cover its first letters.
        x = max(1.6, min(98.4, (m['x'] - 14) / meta['width'] * 100))
        y = max(2.0, min(98.0, (m['y'] + m['h'] / 2) / meta['height'] * 100))
        badges.append(f'<span class="badge" style="left:{x:.2f}%;top:{y:.2f}%">{m["n"]}</span>')
    if legend is not None and len(legend) != len(meta['marks']):
        raise SystemExit(f'{name}: {len(meta["marks"])} markers but {len(legend)} legend lines')
    items = ''.join(f'<li><b>{esc(h)}</b>{" · " + esc(t) if t else ""}</li>' for h, t in legend or [])
    src = (CONFIG['shots'] / f'{name}.png').as_uri()
    return (
        f'<figure style="width:{width}"><div class="shot"><img src="{src}" alt="{esc(alt)}">{"".join(badges)}</div></figure>'
        + (f'<ol class="legend">{items}</ol>' if items else '')
    )


def phone(name: str, caption: str) -> str:
    src = (CONFIG['shots'] / f'{name}.png').as_uri()
    return f'<figure class="phone"><div class="shot"><img src="{src}" alt="{esc(caption)}"></div><figcaption>{esc(caption)}</figcaption></figure>'


def build_html() -> str:
    fonts = CONFIG['fonts']
    site, backup = CONFIG['site'], CONFIG['backup']
    return f"""<!doctype html>
<html lang="th"><head><meta charset="utf-8">
<title>คู่มือการใช้งาน ตรวจสอบคุณสมบัติของฉัน</title>
<style>
@font-face {{ font-family: 'Sarabun'; src: url('{(fonts / 'Sarabun-Regular.ttf').as_uri()}'); font-weight: 400; }}
@font-face {{ font-family: 'Sarabun'; src: url('{(fonts / 'Sarabun-Bold.ttf').as_uri()}'); font-weight: 700; }}
@page {{ size: A4; margin: 16mm 16mm 18mm; }}
:root {{ --green: #1d5c33; --green-tint: #ecf3ee; --orange: #b04a0d; --ink: #2c2a25; --muted: #5c5850; --line: #d9d4ca; }}
* {{ box-sizing: border-box; }}
body {{ font-family: 'Sarabun', sans-serif; font-size: 11.5pt; line-height: 1.55; color: var(--ink); margin: 0; }}
h1 {{ font-size: 26pt; line-height: 1.2; color: var(--green); margin: 0 0 6pt; }}
h2 {{ font-size: 16pt; color: var(--green); margin: 0 0 4pt; padding-bottom: 3pt; border-bottom: 2pt solid var(--orange); break-after: avoid; }}
h3 {{ font-size: 12.5pt; color: var(--orange); margin: 10pt 0 2pt; break-after: avoid; }}
p {{ margin: 0 0 6pt; }}
.lead {{ color: var(--muted); margin-bottom: 8pt; }}
section {{ break-before: page; }}
.cover {{ height: 255mm; display: flex; flex-direction: column; justify-content: center; }}
.cover .kicker {{ color: var(--orange); font-weight: 700; font-size: 13pt; }}
.cover .sub {{ font-size: 14pt; color: var(--muted); margin-bottom: 18pt; }}
.cover .url {{ background: var(--green-tint); border-left: 4pt solid var(--green); padding: 8pt 12pt; font-size: 12pt; }}
.cover .edition {{ margin-top: auto; color: var(--muted); }}
figure {{ margin: 6pt 0 4pt; break-inside: avoid; }}
.shot {{ position: relative; border: 0.75pt solid var(--line); border-radius: 4pt; overflow: hidden; }}
.shot img {{ display: block; width: 100%; }}
.badge {{ position: absolute; transform: translate(-50%, -50%); width: 17pt; height: 17pt; border-radius: 50%;
  background: var(--orange); color: #fff; font-weight: 700; font-size: 10pt; line-height: 17pt; text-align: center;
  border: 1.5pt solid #fff; box-shadow: 0 1pt 3pt rgba(0,0,0,.35); }}
ol.legend {{ margin: 4pt 0 8pt; padding-left: 0; list-style: none; counter-reset: n; break-inside: avoid; }}
ol.legend li {{ counter-increment: n; position: relative; padding-left: 22pt; margin-bottom: 2pt; }}
ol.legend li::before {{ content: counter(n); position: absolute; left: 0; top: 2pt; width: 15pt; height: 15pt; border-radius: 50%;
  background: var(--orange); color: #fff; font-weight: 700; font-size: 9pt; line-height: 15pt; text-align: center; }}
.note {{ background: #f6f3ed; border-left: 3pt solid var(--orange); padding: 5pt 9pt; margin: 6pt 0; break-inside: avoid; }}
.years {{ display: grid; grid-template-columns: repeat(6, 1fr); gap: 3pt; margin: 6pt 0 8pt; text-align: center; font-size: 10pt; }}
.years div {{ background: var(--green-tint); color: var(--green); border-radius: 3pt; padding: 4pt 2pt; }}
.years div.now {{ background: var(--green); color: #fff; }}
.years div.old {{ background: #eeeeec; color: var(--muted); }}
.years b {{ display: block; font-size: 10.5pt; }}
.phones {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 8pt; margin: 6pt 0; }}
.phone {{ margin: 0; }}
.phone figcaption {{ text-align: center; font-size: 10pt; color: var(--muted); margin-top: 3pt; }}
ul {{ margin: 2pt 0 6pt; padding-left: 16pt; }}
li {{ margin-bottom: 2pt; }}
dl.faq dt {{ font-weight: 700; color: var(--green); margin-top: 7pt; break-after: avoid; }}
dl.faq dd {{ margin: 1pt 0 0 0; }}
</style></head><body>

<div class="cover">
  <div class="kicker">คู่มือการใช้งานสำหรับอาจารย์</div>
  <h1>ตรวจสอบคุณสมบัติของฉัน</h1>
  <div class="sub">ระบบตรวจสอบคุณสมบัติอาจารย์ คณะพลังงานและสิ่งแวดล้อม มหาวิทยาลัยพะเยา<br>
  ตามประกาศ กมอ. เรื่องเกณฑ์มาตรฐานหลักสูตร พ.ศ. 2565 (ปริญญาตรี ข้อ 10.1 · บัณฑิตศึกษา ข้อ 9.3–9.4)</div>
  <div class="url">เว็บไซต์: <b>{esc(site)}</b><br>เว็บสำรอง: {esc(backup)}</div>
  <p style="margin-top:14pt">คู่มือนี้อธิบายวิธีเข้าสู่ระบบด้วยอีเมลมหาวิทยาลัย ดูผลคุณสมบัติและรายการผลงานของตนเอง
  และเพิ่มผลงานที่ระบบยังไม่มี ทั้งบนคอมพิวเตอร์และมือถือ</p>
  <div class="edition">{esc(CONFIG['edition'])} · ภาพหน้าจอจากเว็บจริง ใช้ข้อมูลของ รศ.ดร.ธีรชัย อำนวยล้อเจริญ เป็นตัวอย่าง</div>
</div>

<section>
<h2>1. เข้าสู่ระบบด้วยอีเมล</h2>
<p class="lead">เปิดเว็บไซต์ แล้วเลือกเมนู <b>ตรวจสอบคุณสมบัติของฉัน</b> ไม่ต้องตั้งรหัสผ่าน</p>
{figure('login', 'แบบฟอร์มเข้าสู่ระบบด้วยอีเมล', [
    ('ใส่อีเมลมหาวิทยาลัย', 'ต้องเป็นอีเมล @up.ac.th ที่ลงทะเบียนไว้กับคณะ'),
    ('จำเครื่องนี้ไว้ 30 วัน', 'ติ๊กเฉพาะเครื่องส่วนตัว ถ้าไม่ติ๊ก ระบบจำไว้ 12 ชั่วโมงหรือจนปิดเบราว์เซอร์'),
    ('ส่งลิงก์เข้าสู่ระบบ', 'ระบบส่งลิงก์ไปที่อีเมลของท่าน'),
])}
<h3>จากนั้น</h3>
<ul>
  <li>เปิดอีเมลแล้วคลิกลิงก์ จากนั้นกดปุ่ม <b>เข้าสู่ระบบ</b> ในหน้าเว็บที่เปิดขึ้น ลิงก์ใช้ได้ภายใน 24 ชั่วโมงและใช้ได้ครั้งเดียว</li>
  <li>อีเมลอาจใช้เวลา 1–2 นาที ถ้าไม่พบให้ดูกล่อง Junk หรือ Spam</li>
  <li>ขอลิงก์ได้ไม่เกิน 10 ครั้งต่อชั่วโมงต่ออีเมล</li>
  <li>เปิดลิงก์บนเครื่องและเบราว์เซอร์เดียวกับที่จะใช้ดูผล ระบบจำการเข้าสู่ระบบไว้ในเบราว์เซอร์นั้น</li>
</ul>
</section>

<section>
<h2>2. ผลคุณสมบัติของฉัน</h2>
<p class="lead">หลังเข้าสู่ระบบ หน้านี้แสดงเฉพาะข้อมูลของท่าน เลือกปีการศึกษาที่ต้องการดูได้จากเมนูด้านบนขวา</p>
{figure('me-top', 'หน้าผลคุณสมบัติของอาจารย์', [
    ('บัญชีที่เข้าสู่ระบบ', 'อีเมลของท่าน'),
    ('ออกจากระบบ', 'กดทุกครั้งเมื่อใช้เครื่องสาธารณะ'),
    ('ข้อมูลอาจารย์', 'ตำแหน่งวิชาการ วุฒิสูงสุด ปีที่สำเร็จการศึกษา และโปรไฟล์ Google Scholar'),
    ('ผลตามหน้าที่', 'ทุกหน้าที่ของระดับปริญญาตรี โท และเอก พร้อมผล ผ่าน หรือ ไม่ผ่าน'),
    ('ดาวน์โหลด CSV', 'ผลตามหน้าที่เป็นไฟล์ที่เปิดด้วย Excel ได้'),
    ('เหตุผล', 'เกณฑ์ที่หน้าที่นั้นต้องการ และจำนวนผลงานที่ท่านมีในรอบ 5 ปี'),
])}
</section>

<section>
<h2>3. รายการผลงานที่นับ</h2>
<p class="lead">อยู่ใต้ตารางผลตามหน้าที่ บอกว่าผลงานแต่ละเรื่องนับหรือไม่ และนับเป็นงานวิจัยหรือไม่</p>
{figure('me-works', 'รายการผลงานที่นับของอาจารย์', [
    ('ผลงานที่นับในรอบ 5 ปี', 'จำนวนรายการและช่วงเดือนที่นับ'),
    ('แสดงทุกปี', 'ดูผลงานนอกรอบ 5 ปีด้วย (แสดงเป็นสีจาง)'),
    ('ดาวน์โหลด CSV', 'รายการผลงานเป็นไฟล์ที่เปิดด้วย Excel ได้'),
    ('ประเภท', 'วารสาร proceedings หรือโปสเตอร์ พร้อมแหล่งข้อมูลและลิงก์ DOI'),
    ('นับ', 'ใช่ = นับในการประเมิน ถ้าไม่นับ ช่องหมายเหตุบอกเหตุผล'),
])}
</section>

<section>
<h2>4. เพิ่มผลงานของฉัน</h2>
<p class="lead">อยู่ท้ายหน้า ตรวจสอบคุณสมบัติของฉัน ใช้กับผลงานที่ระบบยังไม่มี</p>
{figure('me-add', 'แบบฟอร์มเพิ่มผลงาน', [
    ('เพิ่มผลงานของฉัน', 'หัวข้อของแบบฟอร์ม'),
    ('ปีที่ตีพิมพ์ (ค.ศ.)', 'ช่องที่มีเครื่องหมาย * ต้องกรอก'),
    ('ประเภทผลงาน', 'วารสาร proceedings หรือโปสเตอร์/บทคัดย่อ'),
    ('ชื่อวารสารหรืองานประชุม', 'ใส่ปีที่/ฉบับที่/หน้า และ DOI หรือ URL ถ้ามี'),
    ('เป็นงานวิจัยหรือไม่', 'เลือก ใช่ หรือ ไม่ใช่ (เช่น บทความวิชาการหรือบทความปริทัศน์)'),
    ('ส่งผลงานเพื่อรออนุมัติ', 'ผลงานแสดงเป็น รออนุมัติ และยังไม่นับจนกว่าจะได้รับอนุมัติ'),
], width='92%')}
<div class="note">ระบบไม่รับผลงานซ้ำ ถ้าชื่อเรื่องหรือ DOI ตรงกับผลงานที่มีอยู่แล้ว ·
ถ้าส่งผิด กด <b>ถอน</b> ในรายการ ผลงานที่ฉันเพิ่ม ใต้แบบฟอร์ม</div>
</section>

<section>
<h2>5. ใช้บนมือถือ</h2>
<p class="lead">หน้าเดียวกันจัดใหม่ให้พอดีจอ เมนู ภาพรวม และ ของฉัน อยู่ที่แถบด้านล่าง</p>
<div class="phones">
  {phone('phone-login', '1. เข้าสู่ระบบ')}
  {phone('phone-me', '2. สรุปผลของฉัน')}
  {phone('phone-level', '3. แตะระดับเพื่อดูแต่ละหน้าที่')}
  {phone('phone-add', '4. ปุ่ม เพิ่มผลงาน')}
</div>
<ul>
  <li><b>สรุปผล</b> ตัวเลขด้านบนคือ จำนวนหน้าที่ที่ผ่าน จำนวนผลงานที่นับ และจำนวนงานวิจัย</li>
  <li><b>ระดับ ป.ตรี ป.โท ป.เอก</b> แตะแถวเพื่อดูผลของแต่ละหน้าที่</li>
  <li><b>นับ / ไม่นับ / ทุกปี</b> ปุ่มเลือกรายการผลงานที่จะแสดง แตะผลงานเพื่อดูรายละเอียดและเหตุผลที่ไม่นับ</li>
  <li><b>เพิ่มผลงาน</b> ปุ่มลอยมุมขวาล่าง เปิดแบบฟอร์มเดียวกับหัวข้อ 4</li>
</ul>
<div class="note">ขอลิงก์จากมือถือแล้วเปิดลิงก์ในอีเมลบนมือถือเครื่องเดียวกัน จะเข้าสู่ระบบในเบราว์เซอร์ของมือถือนั้น ·
บน iPhone ถ้าเพิ่มเว็บไว้ที่หน้าจอโฮม (ไอคอน SEEN) ให้เปิดใช้ผ่าน Safari ตามปกติ
ถ้าตอนเพิ่มมีสวิตช์ Open as Web App ให้ปิดไว้ ไม่เช่นนั้นจะต้องเข้าสู่ระบบแยกจาก Safari</div>
</section>

</body></html>
"""


def main() -> None:
    logging.basicConfig(level=logging.INFO, format='%(message)s')
    for name in ['login', 'me-top', 'me-works', 'me-add', 'phone-login', 'phone-me', 'phone-level', 'phone-add']:
        if not (CONFIG['shots'] / f'{name}.png').exists():
            raise FileNotFoundError(f'missing screenshot {name}.png; run ppt-shots.mjs with SET=me first')
    CONFIG['html'].write_text(build_html(), encoding='utf-8')
    log.info('wrote %s', CONFIG['html'])
    subprocess.run(
        [CONFIG['chrome'], '--headless=new', '--disable-gpu', '--allow-file-access-from-files', '--no-pdf-header-footer',
         f'--print-to-pdf={CONFIG["pdf"]}', CONFIG['html'].as_uri()],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    log.info('wrote %s', CONFIG['pdf'])


if __name__ == '__main__':
    main()
