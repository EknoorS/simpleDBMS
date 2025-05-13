# @author Ilias Deschuyter
# @date 2025-5-5

import json
import xml.sax

class PageHandler(xml.sax.ContentHandler):
    def __init__(self, out):
        self.out = out
        self.id = None
        self.text = None
        self.c = 0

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
                if self.c % 10000 == 0: print(f"{self.c}/510000")
                self.c+=1
        self.buf = []

    def characters(self, content):
        self.buf.append(content)

with open("/Volumes/Maxtor/simplewiki-latest-pages-articles/simplewiki-latest-pages-articles.xml","r",encoding="utf8") as fh, \
     open("src/large-data-test/sample2.jsonl","w",encoding="utf8") as out:
    parser = xml.sax.make_parser()
    parser.setContentHandler(PageHandler(out))
    parser.parse(fh)
