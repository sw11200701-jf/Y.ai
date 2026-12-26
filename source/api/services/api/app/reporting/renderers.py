from base64 import b64decode
from functools import lru_cache
from decimal import Decimal
from pathlib import Path
from io import BytesIO
import json
from PIL import Image, ImageDraw, ImageFont
from PIL.PngImagePlugin import PngInfo
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.drawing.image import Image as ExcelImage
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

CURRENCY_LABELS = {"CNY": "人民币元", "HKD": "港元", "USD": "美元", "EUR": "欧元"}

def display(value, ratio=False):
    if value is None:
        return "不可用"
    dec = Decimal(value)
    return f"{dec * 100:.2f}%" if ratio else f"{dec:,.2f}"

def selected_rows(dataset):
    return [r for r in dataset.rows if not r["metric_code"].endswith("_yoy")]

@lru_cache(maxsize=1)
def _label_bytes():
    """Use a small, fixed set of chart glyphs even on hosts without Chinese fonts."""
    data = Path(__file__).with_name("annual-chart-font.txt").read_bytes()
    encoded = data.split(b"-----BEGIN CHART FONT-----", 1)[1]
    return b64decode(b"".join(encoded.split()), validate=True)


def _label_font(size):
    return ImageFont.truetype(BytesIO(_label_bytes()), size)


def _figure_value(value):
    if value is None:
        return "缺失"
    return display(value)


def chart_png(dataset, path: Path):
    """Keep the exact labels in a separate row so adjacent bars can't obscure them."""
    image = Image.new("RGB", (1200, 640), "white")
    draw = ImageDraw.Draw(image)
    heading, normal, small = _label_font(34), _label_font(22), _label_font(18)
    ink, secondary = "#202126", "#575C65"
    colors = {"revenue": "#537493", "net_profit": "#668C82"}
    periods = sorted(dataset.query.periods)
    series = [row for row in dataset.rows if row["metric_code"] in colors]
    amounts = [Decimal(v) for r in series for v in r["values"].values() if v is not None]
    high = max([Decimal(1)] + amounts)
    low = min([Decimal(0)] + amounts)
    span = high - low
    draw.text((36, 18), "营业收入与净利润趋势", fill=ink, font=heading)
    currency = dataset.query.currency
    source = "合成数据  SYNTHETIC DATA" if dataset.synthetic else "业务数据"
    caption = f"{source}   ·   金额单位：{CURRENCY_LABELS.get(currency, currency)}  {currency}"
    draw.text((38, 77), caption, fill=secondary, font=small)
    for index, row in enumerate(series):
        x = 883 + index * 154
        draw.rounded_rectangle((x, 46, x + 20, 66), radius=5, fill=colors[row["metric_code"]])
        draw.text((x + 30, 37), row["label"], fill=ink, font=normal)

    # Scale labels only are compact; amounts remain in the original currency.
    largest = max(abs(high), abs(low))
    scale, suffix = next((n, u) for n, u in ((10**12, "万亿"), (10**8, "亿"), (10**4, "万"), (1, "")) if largest >= n)
    x0, x1, top, bottom = 155, 1168, 145, 442

    def y(value):
        return bottom - int((value - low) / span * (bottom - top))

    for i in range(5):
        value = low + span * Decimal(i) / 4
        pos = y(value)
        draw.line((x0, pos, x1, pos), fill="#E9EBEE", width=2)
        tick = f"{value / scale:.2f}".rstrip("0").rstrip(".")
        draw.text((x0 - 16, pos), tick + (suffix if value else ""), fill=secondary, font=small, anchor="rm")
    baseline = y(Decimal(0))
    draw.line((x0, baseline, x1, baseline), fill="#BCC2CA", width=2)

    step = (x1 - x0) / max(len(periods), 1)
    width = min(64, int(step * .31))
    draw.rounded_rectangle((24, 511, 1176, 610), radius=14, fill="#F5F6F8")
    for index, row in enumerate(series):
        draw.text((45, 536 + index * 48), row["label"], fill=colors[row["metric_code"]], font=normal, anchor="lm")
    labels = [[_figure_value(row["values"].get(p)) for row in series] for p in periods]
    longest = max((len(label) for group in labels for label in group), default=1)
    numbers = _label_font(max(6, min(22, int((step - 7) / (longest * .57)))))
    for index, period in enumerate(periods):
        center = int(x0 + step * (index + .5))
        draw.text((center, 473), period, fill=ink, font=normal, anchor="mm")
        for s, row in enumerate(series):
            raw = row["values"].get(period)
            x = center + (2 * s - len(series) + 1) * (width // 2 + 4)
            if raw is not None:
                yy = y(Decimal(raw))
                if yy != baseline:
                    draw.rectangle((x - width // 2, min(yy, baseline), x + width // 2, max(yy, baseline)),
                                   fill=colors[row["metric_code"]])
            draw.text((center, 536 + s * 48), labels[index][s], font=numbers,
                      fill=ink if raw is not None else secondary, anchor="mm")
    provenance = PngInfo()
    for key, value in {"snapshot_id": dataset.snapshot_id, "dataset_id": dataset.id,
                       "metric_versions": getattr(dataset, "metric_versions", {"all": dataset.metric_version}),
                       "source_refs": dataset.source_refs, "synthetic": dataset.synthetic}.items():
        provenance.add_text(key, value if isinstance(value, str) else json.dumps(value, ensure_ascii=False))
    image.save(path, pnginfo=provenance)

def text(cell, value):
    # Explicit string type prevents entity/source fields becoming spreadsheet formulas.
    cell.value = str(value)
    cell.data_type = "s"

def numeric(cell, value, ratio=False):
    if value is None:
        text(cell, "不可用")
    elif len(str(value).replace("-", "").replace(".", "").lstrip("0")) > 15:
        text(cell, value)
    else:
        cell.value = Decimal(value)
        cell.number_format = '0.00%' if ratio else '#,##0.00;(#,##0.00);"-"'

def configure_print(sheet, *, repeat_rows=None, single_page=False):
    """Fit columns together, allow long detail sheets to continue down the page."""
    sheet.sheet_view.showGridLines = False
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 1 if single_page else 0
    sheet.page_setup.paperSize = sheet.PAPERSIZE_A4
    width = sum(col.width for col in sheet.column_dimensions.values())
    sheet.page_setup.orientation = sheet.ORIENTATION_LANDSCAPE if width > 76 else sheet.ORIENTATION_PORTRAIT
    sheet.page_margins.left = sheet.page_margins.right = 0.35
    sheet.page_margins.top = sheet.page_margins.bottom = 0.5
    sheet.print_options.horizontalCentered = True
    if repeat_rows:
        sheet.print_title_rows = repeat_rows


def _reason(code):
    return {"MISSING_FACT": "数据不全", "ZERO_DENOMINATOR": "分母为零"}.get(code, "请核对数据")


def excel_report(dataset, chart: Path, path: Path):
    wb = Workbook()
    ws = wb.active
    ws.title = "年度分析"
    text(ws["A1"], "年度财务分析 合成数据 SYNTHETIC DATA")
    text(ws["A2"], f"{dataset.query.entity}  {dataset.query.currency}  {dataset.query.unit}  {dataset.query.scope}")
    text(ws["A3"], "snapshot_id: " + dataset.snapshot_id)
    text(ws["A4"], "指标版本 " + dataset.metric_version + "  比率为Decimal快照结果 8位小数")
    periods = sorted(dataset.query.periods)
    headers = ["指标", *periods, "单位", "不可用原因"]
    for col, header in enumerate(headers, 1):
        text(ws.cell(6, col), header)
    for rownum, row in enumerate(dataset.rows, 7):
        text(ws.cell(rownum, 1), row["label"])
        for col, period in enumerate(periods, 2):
            numeric(ws.cell(rownum, col), row["values"].get(period), row["unit"] == "ratio")
        text(ws.cell(rownum, len(periods)+2), "百分比" if row["unit"] == "ratio" else
             CURRENCY_LABELS.get(dataset.query.currency, dataset.query.currency))
        text(ws.cell(rownum, len(periods)+3), "; ".join(f"{p} {_reason(reason)}" for p, reason in row["reasons"].items()))
    ws.column_dimensions["A"].width = 28
    for col in range(2, len(periods)+2):
        ws.column_dimensions[chr(64+col)].width = 22
    ws.column_dimensions[chr(64+len(periods)+2)].width = 18
    ws.column_dimensions[chr(64+len(periods)+3)].width = 48
    for row in range(7, 7 + len(dataset.rows)):
        ws.row_dimensions[row].height = max(22, 16 * ((len(ws.cell(row, len(headers)).value) + 42) // 43))
    ws.freeze_panes = "B7"
    for row in range(1, 5):
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=max(5, len(headers)))
    ws.row_dimensions[6].height = 22
    ws["A1"].font = Font(size=17, bold=True, color="283848")
    ws.row_dimensions[1].height = 30
    img = ExcelImage(str(chart))
    # Keep the chart in the printable table width, including a single-year report.
    img.width, img.height = 840, 448
    ws.add_image(img, f"A{len(dataset.rows)+10}")
    facts = wb.create_sheet("来源底表")
    fields = ["entity", "period", "metric_code", "amount", "currency", "unit", "scope", "source_ref", "synthetic"]
    facts.append(fields)
    for rownum, f in enumerate(dataset.facts, 2):
        data = f.model_dump(mode="json")
        for col, field in enumerate(fields, 1):
            # Keep authoritative amounts as exact decimal text in source sheet.
            text(facts.cell(rownum, col), data[field])
    for col, width in zip("ABCDEFGHI", (23, 11, 22, 25, 11, 10, 18, 56, 12)):
        facts.column_dimensions[col].width = width
    facts.freeze_panes = "A2"
    facts.auto_filter.ref = facts.dimensions
    for row in range(2, facts.max_row + 1):
        source_length = len(str(facts.cell(row, 8).value or ""))
        facts.row_dimensions[row].height = 18 * max(2, (source_length + 48) // 49)
    policy = wb.create_sheet("计算口径")
    for line in ["合成数据 SYNTHETIC DATA 固定年度分析模板", "snapshot_id: " + dataset.snapshot_id,
                 "指标版本 " + dataset.metric_version, "同比 = (本年 - 上年) / abs(上年)，只比较相邻日历年。",
                 "负基数使用绝对值，仅为Demo规则，尚未由真实客户确认；零分母不可用 ZERO_DENOMINATOR；缺失 MISSING_FACT。",
                 "净利率 = 净利润 / 营业收入；资产负债率 = 负债 / 资产。",
                 "金额不变，比率按ROUND_HALF_UP保留8位小数。显示百分比保留2位。",
                 "Excel为已验证快照，不在Excel重新计算财务数值。底表金额文本保留精度。",
                 "固定年度分析报告，不是完整法定年报。"]:
        policy.append([line])
    policy.column_dimensions["A"].width = 120
    for sheet, header_row in ((ws, 6), (facts, 1)):
        for cell in sheet[header_row]:
            cell.fill = PatternFill("solid", fgColor="405E78")
            cell.font = Font(color="FFFFFF", bold=True)
        for row in sheet.iter_rows(min_row=header_row+1):
            for cell in row:
                cell.alignment = Alignment(vertical="top", wrap_text=True)
    # Keep year headings aligned with their values and distinguish the unit column.
    for row_number in range(6, len(dataset.rows) + 7):
        for column in range(1, len(headers) + 1):
            cell = ws.cell(row_number, column)
            is_unit = column == len(headers) - 1
            is_value = 1 < column < len(headers) - 1
            align = "right" if is_value else ("center" if is_unit else "left")
            cell.alignment = Alignment(horizontal=align, vertical="center", wrap_text=True,
                                       indent=0 if is_unit else 1)
            cell.font = Font(name="Microsoft YaHei", size=10, bold=row_number == 6,
                             color="FFFFFF" if row_number == 6 else "283848")
            if row_number > 6 and row_number % 2 == 1:
                cell.fill = PatternFill("solid", fgColor="F4F6F8")
    for row in range(2, 5):
        ws.cell(row, 1).font = Font(name="Microsoft YaHei", size=9, color="59636F")
        ws.row_dimensions[row].height = 17
    configure_print(ws, single_page=True)
    configure_print(facts, repeat_rows="1:1")
    configure_print(policy)
    for row in policy.iter_rows():
        row[0].alignment = Alignment(wrap_text=True, vertical="top")
        policy.row_dimensions[row[0].row].height = 34
    wb.save(path)

def word_report(dataset, chart: Path, path: Path):
    doc = Document()
    section = doc.sections[0]
    section.top_margin = section.bottom_margin = Inches(.65)
    section.left_margin = section.right_margin = Inches(.7)
    for name in ("Normal", "Title", "Subtitle", "Heading 1", "Heading 2"):
        style = doc.styles[name]
        style.font.name = "Microsoft YaHei"
        style.element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
        style.font.color.rgb = RGBColor.from_string("000000")
    doc.styles["Normal"].font.size = Pt(9)
    doc.styles["Normal"].paragraph_format.space_after = Pt(5)
    doc.styles["Title"].font.size = Pt(22)
    doc.add_paragraph("年度财务分析报告", "Title")
    doc.styles["Subtitle"].font.size = Pt(10)
    doc.styles["Subtitle"].font.italic = False
    doc.add_paragraph("合成数据 SYNTHETIC DATA", "Subtitle")
    doc.add_paragraph(f"主体 {dataset.query.entity}；年度 {' / '.join(sorted(dataset.query.periods))}；币种 {dataset.query.currency}；单位 元；口径 {dataset.query.scope}。")
    lookup = {r["metric_code"]: r for r in dataset.rows}
    last = max(dataset.query.periods)
    def growth(code):
        row = lookup.get(code + "_yoy")
        if not row:
            return "不可用（数据不全）"
        value = row["values"].get(last)
        return display(value, True) if value is not None else "不可用（" + _reason(row["reasons"].get(last)) + "）"
    doc.add_paragraph(f"{last}年营业收入同比 {growth('revenue')}，净利润同比 {growth('net_profit')}。下表和趋势图使用同一数据快照，缺失值保留为不可用。")
    doc.add_heading("财务指标", level=1)
    periods = sorted(dataset.query.periods)
    table = doc.add_table(rows=1, cols=len(periods)+1)
    table.style = "Light Shading Accent 1"
    for cell, value in zip(table.rows[0].cells, ["指标", *periods]):
        cell.text = value
    for row in selected_rows(dataset):
        cells = table.add_row().cells
        cells[0].text = row["label"]
        for i, period in enumerate(periods, 1):
            cells[i].text = display(row["values"].get(period), row["unit"] == "ratio")
    chart_run = doc.add_paragraph()
    chart_run.paragraph_format.space_before = Pt(10)
    chart_run.add_run().add_picture(str(chart), width=Inches(6.8))
    doc.add_paragraph("图表金额与表格及来源底表一致；缺失期间显示缺失，不补零。")
    doc.add_page_break()
    doc.add_heading("计算口径与来源", level=1)
    doc.add_paragraph("同比 = (本年 - 上年) / abs(上年)，只比较相邻日历年。负基数同比按上年绝对值计算。净利率 = 净利润 / 营业收入；资产负债率 = 负债 / 资产。金额保留原始精度，比率以 Decimal 计算并按 ROUND_HALF_UP 保留8位小数，展示百分比保留2位。")
    doc.add_paragraph("固定年度分析模板，不是完整法定年报。所有数据显著标记合成。负基数同比仅为Demo公式规则，尚未由真实客户确认。")
    doc.add_paragraph("snapshot_id " + dataset.snapshot_id)
    doc.add_paragraph("指标版本 " + dataset.metric_version)
    doc.add_paragraph("dataset_id " + dataset.id)
    if dataset.warnings:
        doc.add_heading("不可用原因", level=2)
        for warning in dataset.warnings:
            label = lookup[warning["metric_code"]]["label"]
            doc.add_paragraph(f"{warning['period']} 年 · {label} · {_reason(warning['code'])}")
    doc.add_heading("来源追溯", level=2)
    for f in dataset.facts:
        p = doc.add_paragraph(f"{f.period} {f.metric_code}  {f.amount} {f.currency} {f.unit}\n{f.source_ref}")
        p.paragraph_format.keep_together = True
        for run in p.runs:
            run.font.size = Pt(8)
    doc.core_properties.title = "年度财务分析报告 合成数据"
    doc.core_properties.author = "Finance Agent Demo"
    doc.save(path)
