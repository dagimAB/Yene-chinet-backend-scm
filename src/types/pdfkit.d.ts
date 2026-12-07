declare module "pdfkit" {
  // Minimal declarations used by this project
  import { Readable } from "stream";

  interface ImageOptions {
    width?: number;
    height?: number;
  }

  interface TextOptions {
    align?: "left" | "center" | "right" | "justify";
    underline?: boolean;
    width?: number;
  }

  class PDFDocument extends Readable {
    page: { width: number };
    y: number;
    constructor(options?: any);
    pipe(dest: NodeJS.WritableStream): NodeJS.WritableStream;
    image(src: string | Buffer, x?: number, y?: number, options?: ImageOptions): this;
    // text can be called with (text, options) or (text, x, y, options)
    text(text: string, options?: TextOptions): this;
    text(text: string, x?: number, y?: number, options?: TextOptions): this;
    fontSize(size: number): this;
    fillColor(color: string): this;
    fill(color: string): this;
    moveDown(count?: number): this;
    rect(x: number, y: number, w: number, h: number): this;
    stroke(): this;
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    end(): this;
  }

  export = PDFDocument;
}
