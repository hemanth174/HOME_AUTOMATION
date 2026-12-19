"""Generate the public guide from the assistant's curated product corpus."""
import json
from pathlib import Path
from xml.sax.saxutils import escape
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.pagesizes import A4
from reportlab.platypus import Paragraph
from reportlab.pdfgen import canvas

root = Path(__file__).resolve().parents[1]
pages = json.loads((root / "src/lib/vikatech-product-guide.json").read_text(encoding="utf-8"))
output = root / "public/vikatech-product-guide.pdf"
pdf = canvas.Canvas(str(output), pagesize=A4, pageCompression=1, invariant=1)
pdf.setTitle("VikaTech Product Guide")
pdf.setAuthor("VikaTech")
width, height = A4
ink = colors.HexColor("#18283d")
blue = colors.HexColor("#315e9c")
muted = colors.HexColor("#526070")
body = ParagraphStyle("Body", fontName="Helvetica", fontSize=11, leading=16, textColor=muted)

for number, page in enumerate(pages, 1):
    pdf.setFillColor(colors.HexColor("#f6f5f2"))
    pdf.rect(0, 0, width, height, fill=1, stroke=0)
    pdf.setFillColor(blue)
    pdf.setFont("Helvetica-Bold", 10)
    pdf.drawString(50, height - 58, "VIKATECH   /   PRODUCT GUIDE")
    pdf.setFillColor(ink)
    pdf.setFont("Helvetica-Bold", 28)
    pdf.drawString(50, height - 102, page["title"])
    y = height - 147
    for section in page["sections"]:
        pdf.setStrokeColor(colors.HexColor("#d5dde5"))
        pdf.line(50, y + 15, width - 50, y + 15)
        pdf.setFillColor(ink)
        pdf.setFont("Helvetica-Bold", 14)
        pdf.drawString(50, y - 6, section["title"])
        paragraph = Paragraph(escape(section["text"]), body)
        _, block = paragraph.wrap(width - 100, height)
        paragraph.drawOn(pdf, 50, y - 23 - block)
        y -= block + 55
    if y < 82:
        raise ValueError(f"Guide sections overflow page {number}")
    pdf.setFont("Helvetica", 9)
    pdf.setFillColor(muted)
    pdf.drawString(50, 43, "VikaTech   /   Public product information")
    pdf.drawRightString(width - 50, 43, f"{number} / {len(pages)}")
    pdf.showPage()

pdf.save()
print(output)
