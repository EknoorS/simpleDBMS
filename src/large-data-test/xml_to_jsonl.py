# @author Ilias Deschuyter
# @date 2025-5-5

import json
import xml.sax

class PageHandler(xml.sax.ContentHandler):
    def __init__(self, out):
        self.out = out
        self.current = None

    def startElement(self, name, attrs):
        if name == "page":
            self.current = {"id":"", "_text":""}
        self.buf = []

    def endElement(self, name):
        text = "".join(self.buf).strip()
        if self.current is not None:
            if name == "title":
                self.current["id"] = text
            elif name == "text":
                self.current["_text"] = text
            elif name == "page":
                json.dump(self.current, self.out, ensure_ascii=False)
                self.out.write("\n")
                self.current = None
        self.buf = []

    def characters(self, content):
        self.buf.append(content)

with open("src/large-data-test/sample.xml","r",encoding="utf8") as fh, \
     open("src/large-data-test/sample.jsonl","w",encoding="utf8") as out:
    parser = xml.sax.make_parser()
    parser.setContentHandler(PageHandler(out))
    parser.parse(fh)
