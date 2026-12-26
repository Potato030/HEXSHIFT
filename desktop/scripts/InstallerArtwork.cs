using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;

// Inno scales its background as one 497:360 image. Keep page text, controls and
// progress native so they still respond to language, keyboard and DPI changes.
internal static class InstallerArtwork
{
    const float Width = 497 * 4f / 3, Height = 480;
    static Color Hex(int rgb) { return Color.FromArgb(255, Color.FromArgb(rgb)); }

    static LinearGradientBrush Spectrum(PointF start, PointF end)
    {
        var brush = new LinearGradientBrush(start, end, Color.White, Color.Black);
        brush.InterpolationColors = new ColorBlend {
            Colors = new [] { Hex(0xda35fd), Hex(0xc349fc), Hex(0x9671fa), Hex(0x718ef3), Hex(0x35d2f5), Hex(0x14ecf7) },
            Positions = new [] { 0f, .20f, .40f, .57f, .81f, 1f }
        };
        brush.WrapMode = WrapMode.TileFlipXY;
        return brush;
    }

    static void Glow(Graphics g, float x, float y, float width, float height, Color color)
    {
        using (var shape = new GraphicsPath()) {
            shape.AddEllipse(x - width, y - height, width * 2, height * 2);
            using (var brush = new PathGradientBrush(shape)) {
                brush.CenterColor = color;
                brush.SurroundColors = new [] { Color.FromArgb(0, color) };
                g.FillPath(brush, shape);
            }
        }
    }

    static PointF Corner(int n, float radius, float angle)
    {
        double a = n * Math.PI / 3 + angle;
        return new PointF((float)Math.Cos(a) * radius, (float)Math.Sin(a) * radius);
    }

    static void Traces(Graphics g)
    {
        Glow(g, 463, 0, 292, 220, Color.FromArgb(67, 92, 57, 201));
        Glow(g, 631, 53, 198, 169, Color.FromArgb(58, 0, 162, 214));
        for (int i = 0; i < 23; i++) {
            float radius = 140 - i * 4.6f;
            float angle = (i * 2.9f - 44) * (float)Math.PI / 180;
            var state = g.Save();
            g.TranslateTransform(557 + i * 3.6f, 43 - i * 1.86f);
            using (var path = new GraphicsPath()) {
                for (int n = 0; n < 6; n++) {
                    PointF p = Corner(n, radius, angle);
                    path.AddBezier(Corner(n, radius * .94f, angle - .112f),
                        p, p, Corner(n, radius * .94f, angle + .112f));
                }
                path.CloseFigure();
                using (var brush = Spectrum(new PointF(-radius, -radius * .4f), new PointF(radius, radius * .5f)))
                using (var pen = new Pen(brush, i % 6 == 0 ? 1.25f : .92f)) {
                    var blend = brush.InterpolationColors;
                    var colors = blend.Colors;
                    for (int j = 0; j < colors.Length; j++)
                        colors[j] = Color.FromArgb(i % 6 == 0 ? 174 : 85, colors[j]);
                    blend.Colors = colors;
                    brush.InterpolationColors = blend;
                    pen.Brush = brush;
                    g.DrawPath(pen, path);
                }
            }
            g.Restore(state);
        }
    }

    static void Brand(Graphics g, string icon, string version)
    {
        using (var mark = Image.FromFile(icon)) g.DrawImage(mark, 40, 36, 46, 46);
        using (var font = new Font("Segoe UI Black", 23, FontStyle.Regular, GraphicsUnit.Pixel))
        using (var small = new Font("Segoe UI", 14, FontStyle.Bold, GraphicsUnit.Pixel))
        using (var muted = new SolidBrush(Hex(0x9eb4c3)))
        using (var format = StringFormat.GenericTypographic) {
            float start = 98;
            g.DrawString("HEX", font, Brushes.White, start, 43, format);
            start += g.MeasureString("HEX", font, 500, format).Width;
            float end = start + g.MeasureString("SHIFT", font, 500, format).Width;
            using (var ink = Spectrum(new PointF(start, 48), new PointF(end, 68)))
                g.DrawString("SHIFT", font, ink, start, 43, format);
            g.DrawString("v" + version, small, muted, end + 13, 52, format);
        }
    }

    static void Main(string[] args)
    {
        using (var bitmap = new Bitmap(497 * 4, 360 * 4, PixelFormat.Format24bppRgb))
        using (var g = Graphics.FromImage(bitmap)) {
            g.ScaleTransform(bitmap.Width / Width, bitmap.Height / Height);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            g.Clear(Hex(0x131a20));
            Traces(g);
            Brand(g, args[0], args[2]);
            using (var line = new Pen(Hex(0x2b363f), 1)) g.DrawLine(line, 40, 398, Width - 40, 398);
            bitmap.Save(Path.Combine(args[1], "wizard.png"), ImageFormat.Png);
        }
    }
}
