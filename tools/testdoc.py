# Тестовый Word: заголовки, списки, таблица, формула, индекс, картинка
import sys, io
from docx import Document
from docx.oxml import parse_xml
from PIL import Image, ImageDraw
d = Document()
d.add_heading('Отчёт по практике', 1)
p = d.add_paragraph('Первый абзац с '); p.add_run('подчёркнутым').underline = True; p.add_run(' словом и формулой E=mc'); r = p.add_run('2'); r.font.superscript = True; p.add_run(' внутри.')
for t in ('сбор данных', 'обработка'): d.add_paragraph(t, style='List Bullet')
for t in ('первый шаг', 'второй шаг'): d.add_paragraph(t, style='List Number')
M = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"'
q = d.add_paragraph()
q._p.append(parse_xml(f'<m:oMathPara {M}><m:oMath><m:r><m:t>y=</m:t></m:r><m:f><m:num><m:r><m:t>a+b</m:t></m:r></m:num><m:den><m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e><m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:e></m:rad></m:den></m:f></m:oMath></m:oMathPara>'))
t = d.add_table(2, 3)
for i, row in enumerate((('Имя', 'План', 'Факт'), ('Отдел', '10', '12'))):
    for j, c in enumerate(row): t.cell(i, j).text = c
im = Image.new('RGB', (500, 200), 'white'); g = ImageDraw.Draw(im); g.rectangle((20, 60, 180, 140), outline='black', width=4); g.line((180, 100, 320, 100), fill='black', width=4); g.ellipse((320, 50, 480, 150), outline='black', width=4)
b = io.BytesIO(); im.save(b, 'PNG'); b.seek(0); d.add_picture(b)
d.add_paragraph('Конец документа.')
d.save(sys.argv[1])
