# @author Ilias Deschuyter
# @date 2025-5-5

import json
import xml.sax

class PageHandler(xml.sax.ContentHandler):
    def __init__(self, out):
        self.out = out
        self.id = None
        self.text = None

    def startElement(self, name, attrs):
        if name == "page":
            self.id = ""
            self.text = ""
        self.buf = []

    def endElement(self, name):
        text = "".join(self.buf).strip()
        if self.id is not None:
            if name == "title":
                self.id = text
            elif name == "text":
                self.text = text
            elif name == "page":
                json.dump({"document":[["id", self.id],["_text", self.text]]}, self.out, ensure_ascii=False)
                self.out.write("\n")
                self.id = None
                self.text = None
        self.buf = []

    def characters(self, content):
        self.buf.append(content)

with open("src/large-data-test/sample.xml","r",encoding="utf8") as fh, \
     open("src/large-data-test/sample.jsonl","w",encoding="utf8") as out:
    parser = xml.sax.make_parser()
    parser.setContentHandler(PageHandler(out))
    parser.parse(fh)
