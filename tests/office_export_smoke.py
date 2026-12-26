"""Verify real exports using only ZIP/XML readers, independently of the renderer."""
from io import BytesIO
from pathlib import Path
import sys
import unittest
from xml.etree import ElementTree
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "source/api/services/api"))
from app.reporting.document_renderers import render_document


class OfficeExport(unittest.TestCase):
    def test_chinese_word_styles_support_mixed_text(self):
        data = {"title": "现金流预测", "subtitle": "财务部",
                "sections": [{"heading": "本期", "paragraphs": ["第 3 周预计余额 18 万元。"]}]}
        document = render_document(tool_id="document.word.v1", arguments=data)
        self.assertEqual(document.extension, "docx")
        with ZipFile(BytesIO(document.content)) as package:
            self.assertIsNone(package.testzip())
            styles = ElementTree.fromstring(package.read("word/styles.xml"))
            body = ElementTree.fromstring(package.read("word/document.xml"))
        w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        for name in ("Normal", "Title", "Subtitle", "Heading1"):
            style = styles.find(f"{w}style[@{w}styleId='{name}']")
            fonts = style.find(f"{w}rPr/{w}rFonts")
            for script in ("ascii", "hAnsi", "eastAsia"):
                self.assertEqual(fonts.get(w + script), "Microsoft YaHei", (name, script))
        self.assertIn("第 3 周预计余额 18 万元。", "".join(body.itertext()))

    def test_chart_with_no_system_fonts_keeps_amounts_and_missing_values(self):
        from tempfile import TemporaryDirectory
        from types import SimpleNamespace
        from unittest.mock import patch
        from PIL import Image, ImageDraw
        from app.reporting.renderers import chart_png, _label_font

        font = _label_font(18)
        self.assertEqual(font.getname()[0], "Yai Annual Labels")
        self.assertNotEqual(bytes(font.getmask("利")), bytes(font.getmask("润")))
        data = SimpleNamespace(
            query=SimpleNamespace(currency="CNY", periods=["2023", "2024", "2025"]),
            rows=[{"metric_code": "revenue", "label": "营业收入",
                   "values": {"2023": None, "2024": "0", "2025": "12500000.5"}},
                  {"metric_code": "net_profit", "label": "净利润",
                   "values": {"2023": "-30.12", "2024": "801", "2025": "1820000.25"}}],
            id="demo", snapshot_id="source", synthetic=True, source_refs=["sample"], metric_version="1")
        captions = []
        original = ImageDraw.ImageDraw.text

        def record(draw, point, value, **opts):
            captions.append(value)
            return original(draw, point, value, **opts)

        with TemporaryDirectory() as tmp, patch.object(ImageDraw.ImageDraw, "text", record):
            output = Path(tmp) / "chart.png"
            chart_png(data, output)
            with Image.open(output) as im:
                self.assertEqual(im.info["snapshot_id"], "source")
                self.assertEqual(im.info["dataset_id"], "demo")
                self.assertEqual(im.size, (1200, 640))
                im.verify()
        for value in ["缺失", "0.00", "-30.12", "12,500,000.50", "1,820,000.25"]:
            self.assertIn(value, captions)

    def test_workbook_keeps_each_row_on_one_printed_page(self):
        from openpyxl import load_workbook

        data = {"title": "资金安排", "sheets": [{"name": "每周收支",
                "columns": [{"name": "期间", "type": "text"}, {"name": "余额", "type": "integer"}],
                "rows": [["第 3 周", 18], ["第 4 周", 73]]}]}
        out = render_document(tool_id="document.excel.v1", arguments=data)
        sheet = load_workbook(BytesIO(out.content)).active
        self.assertTrue(sheet.sheet_properties.pageSetUpPr.fitToPage)
        self.assertEqual(sheet.page_setup.fitToWidth, 1)
        self.assertEqual(sheet.page_setup.fitToHeight, 0)
        self.assertEqual(sheet.print_title_rows.replace("$", ""), "4:4")
        self.assertEqual(sheet["B5"].value, 18)

    def test_powerpoint_table_is_an_editable_office_table(self):
        table = {"headers": ["周次", "余额（万元）"], "rows": [["第 3 周", "18"], ["第 4 周", "73"]]}
        data = {"title": "现金流预测", "slides": [
            {"title": "提醒", "bullets": ["请核对回款日期。"]},
            {"title": "每周收支", "table": table},
        ]}
        document = render_document(tool_id="document.powerpoint.v1", arguments=data)
        self.assertEqual(document.extension, "pptx")
        with ZipFile(BytesIO(document.content)) as package:
            self.assertIsNone(package.testzip())
            sheet = ElementTree.fromstring(package.read("ppt/slides/slide2.xml"))
        ns = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main"}
        frame, = sheet.findall(".//a:graphicData", ns)
        self.assertEqual(frame.get("uri"), "http://schemas.openxmlformats.org/drawingml/2006/table")
        rows = frame.findall("./a:tbl/a:tr", ns)
        self.assertEqual([[cell.find(".//a:t", ns).text for cell in row.findall("a:tc", ns)]
                          for row in rows], [table["headers"], *table["rows"]])
        for cell in frame.findall(".//a:tcPr", ns):
            self.assertEqual([part.tag.rsplit("}", 1)[-1] for part in cell],
                             ["lnL", "lnR", "lnT", "lnB", "solidFill"])


if __name__ == "__main__":
    unittest.main()
