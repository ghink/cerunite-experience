"""验证同一站点模板可生成相互独立的部署包"""

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from zipfile import ZipFile

from generate import api_origin, generate


class GeneratorTest(TestCase):
    """检查地址校验、站点内容和重复生成"""

    def test_two_sites_from_one_template(self):
        """核对所有静态页面使用所选地址，其他文件保留原始内容"""
        template = Path(__file__).resolve().parents[1] / "apps/account/.output/public"
        with TemporaryDirectory() as directory:
            output = Path(directory) / "site.zip"
            for origin in ("https://one.example.test", "https://two.example.test:8443"):
                generate(template, origin, output)
                with ZipFile(output) as archive:
                    names = set(archive.namelist())
                    self.assertTrue({"index.html", "404.html", "login/index.html"} <= names)
                    self.assertEqual(names, {p.relative_to(template).as_posix()
                                             for p in template.rglob("*") if p.is_file()})
                    for name in names:
                        original = (template / name).read_bytes()
                        result = archive.read(name)
                        if name.endswith(".html"):
                            self.assertIn(f'apiBase:"{origin}"'.encode(), result)
                            self.assertNotIn(b"__CERUNITE_API_ORIGIN__", result)
                        else:
                            self.assertEqual(result, original)
                            self.assertNotIn(b"__CERUNITE_API_ORIGIN__", result)

    def test_https_origin(self):
        """接受域名、IPv6 和端口，并拒绝带凭据或业务路径的地址"""
        self.assertEqual(api_origin("https://API.Example.test:443/"), "https://api.example.test")
        self.assertEqual(api_origin("https://faß.example"), "https://faß.example")
        self.assertEqual(api_origin("https://[2001:db8::1]:8443/"), "https://[2001:db8::1]:8443")
        for invalid in ("", "http://api.example.test", "https://a.test/api/v1", "https://u@a.test",
                        "https://a.test?", "https://a.test#fragment", "https://a.test:65536",
                        "https://a.test:0", "https://[::1]x", "https://a.test\n", "https://999.0.0.1"):
            with self.subTest(origin=invalid), self.assertRaises(ValueError):
                api_origin(invalid)

    def test_incomplete_template_preserves_previous_site(self):
        """模板生成失败时保留原有部署包"""
        with TemporaryDirectory() as directory:
            root = Path(directory)
            template = root / "template"
            template.mkdir()
            (template / "index.html").write_text("<html></html>")
            output = root / "site.zip"
            output.write_bytes(b"previous")
            with self.assertRaises(ValueError):
                generate(template, "https://api.example.test", output)
            self.assertEqual(output.read_bytes(), b"previous")
            self.assertEqual(set(root.iterdir()), {template, output})
