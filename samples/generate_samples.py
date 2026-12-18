"""Generate the synthetic PDF / PNG sample documents (and invalid files) used for demos and tests.

Usage: python3 samples/generate_samples.py   (requires: pip install reportlab pillow)
All names, numbers and organisations are fictional.
"""
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).parent


def write_pdf(path: Path, title: str, lines: list[str]) -> None:
    c = canvas.Canvas(str(path), pagesize=A4)
    _, height = A4
    y = height - 60
    c.setFont("Helvetica-Bold", 14)
    c.drawString(50, y, title)
    y -= 30
    c.setFont("Helvetica", 11)
    for line in lines:
        if y < 60:
            c.showPage()
            c.setFont("Helvetica", 11)
            y = height - 60
        c.drawString(50, y, line)
        y -= 18
    c.save()


write_pdf(
    ROOT / "loan-application" / "03_food_business_licence.pdf",
    "RIVERTON DISTRICT COUNCIL (FICTIONAL) - FOOD BUSINESS LICENCE",
    [
        "This is a synthetic document created for software testing.",
        "",
        "Licence number: FHL-2219-0054",
        "Licence type: Food production and retail",
        "Licence holder: Priya Raman",
        "Company name: Northwind Bakery Ltd",
        "Registered address: 17 Mill Lane, Riverton",
        "Postcode: RV4 7QB",
        "Date of issue: 01/02/2024",
        "Expiry date: 31/01/2027",
        "",
        "Conditions:",
        "The licence holder must renew this licence before the expiry date.",
        "The premises must pass an annual hygiene inspection.",
    ],
)

write_pdf(
    ROOT / "loan-application" / "04_financial_statements_fy2026.pdf",
    "NORTHWIND BAKERY LTD - FINANCIAL STATEMENTS (SYNTHETIC)",
    [
        "Company name: Northwind Bakery Ltd",
        "Company registration number: NB-558201",
        "Financial year end: 31 March 2026",
        "",
        "Revenue: £1,080,000",
        "Net profit: £96,500",
        "Total assets: £640,000",
        "Total liabilities: £410,000",
        "Cash balance: £31,200",
        "Number of employees: 18",
        "",
        "Director: Priya Raman",
        "Approved by the board on 14 July 2026.",
    ],
)

# A "scanned" ID card as an image, for the OCR path.
img = Image.new("RGB", (900, 420), "white")
draw = ImageDraw.Draw(img)
try:
    font = ImageFont.truetype("DejaVuSans.ttf", 30)
    big = ImageFont.truetype("DejaVuSans-Bold.ttf", 34)
except OSError:
    font = big = ImageFont.load_default()
draw.rectangle([10, 10, 890, 410], outline="black", width=3)
draw.text((40, 30), "SYNTHETIC ID CARD - TEST ONLY", fill="black", font=big)
rows = [
    "Name: Priya Raman",
    "Date of birth: 14/03/1988",
    "Address: 42 Willow Street, Riverton",
    "Postcode: RV4 7QP",
    "ID number: TST-4471-209",
]
for i, r in enumerate(rows):
    draw.text((40, 110 + i * 55), r, fill="black", font=font)
img.save(ROOT / "loan-application" / "05_identity_card_scan.png")

# Invalid samples for error-handling demos.
inv = ROOT / "invalid"
inv.mkdir(exist_ok=True)
(inv / "renamed_not_really.pdf").write_text("This is plain text pretending to be a PDF.\n")
(inv / "empty.txt").write_text("")
(inv / "unsupported.docx").write_bytes(b"PK\x03\x04 fake docx")
(inv / "binary_garbage.csv").write_bytes(bytes(range(256)) * 4)
print("Samples generated.")
