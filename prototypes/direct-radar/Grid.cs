// Build-time reader for the two published reflectivity encodings. Only .NET BCL.
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Text;

public sealed class RadarGrid {
    public int width, height;
    public double west, north, dx, dy;
    public string projection;
    public byte[] cells;
    static ushort U16(byte[] b,int p) { return (ushort)(b[p]*256+b[p+1]); }
    static int U32(byte[] b,int p) { return (U16(b,p)<<16)|U16(b,p+2); }
    static int Signed(ushort n) { return (n&32768)==0?n:-(n&32767); }
    static byte Echo(double v) {
        if (Double.IsNaN(v) || v == -99) return 1; // within coverage, undetected
        if (Double.IsInfinity(v) || v < -99) return 0;
        return (byte)Math.Max(2, Math.Min(255, 2+Math.Round((v+32)*2)));
    }
    static byte[] Gunzip(byte[] input) {
        using(var src=new MemoryStream(input))
        using(var stream=new GZipStream(src,CompressionMode.Decompress))
        using(var dst=new MemoryStream()) {stream.CopyTo(dst);return dst.ToArray();}
    }
    static void Inflate(byte[] b,int off,int size,byte[] result) {
        using(var src=new MemoryStream(b,off+2,size-6))
        using(var z=new DeflateStream(src,CompressionMode.Decompress)) {
            int pos=0;
            while(pos<result.Length) {
                int n=z.Read(result,pos,result.Length-pos);
                if(n==0) throw new InvalidDataException("Truncated radar grid");
                pos+=n;
            }
        }
    }
    public static RadarGrid Noaa(byte[] file) {
        byte[] b=Gunzip(file);
        RadarGrid g=new RadarGrid();
        int png=0; double reference=0,binary=0,decimalScale=0;
        for(int p=16;p<b.Length-4;) {
            int length=U32(b,p);
            if(length<5 || length>b.Length-p) throw new InvalidDataException("Bad GRIB section");
            switch(b[p+4]) {
            case 3:
                if(U16(b,p+12)!=0 || b[p+71]!=0) throw new InvalidDataException("Unsupported grid scan");
                g.width=U32(b,p+30);g.height=U32(b,p+34);
                g.dx=U32(b,p+63)*1e-6;g.dy=U32(b,p+67)*1e-6;
                g.west=U32(b,p+50)*1e-6-g.dx/2;
                g.north=U32(b,p+46)*1e-6+g.dy/2;
                g.projection="geographic"; break;
            case 5:
                if(U16(b,p+9)!=41 || b[p+19]!=16) throw new InvalidDataException("Unsupported GRIB packing");
                byte[] f={b[p+14],b[p+13],b[p+12],b[p+11]};
                reference=BitConverter.ToSingle(f,0);
                binary=Math.Pow(2,Signed(U16(b,p+15)));
                decimalScale=Math.Pow(10,-Signed(U16(b,p+17))); break;
            case 6: if(b[p+5]!=255) throw new InvalidDataException("Unsupported bitmap"); break;
            case 7: png=p+5;break;
            }
            p+=length;
        }
        if(png==0 || b[png+24]!=16 || b[png+25]!=0 || b[png+28]!=0 ||
           U32(b,png+16)!=g.width || U32(b,png+20)!=g.height || binary==0)
            throw new InvalidDataException("Invalid NOAA PNG");
        byte[] rows=new byte[checked((2*g.width+1)*g.height)];
        using(var data=new MemoryStream()) {
            for(int p=png+8;p<b.Length-12;) {
                int n=U32(b,p);string tag=Encoding.ASCII.GetString(b,p+4,4);
                if(tag=="IEND") break;
                if(tag=="IDAT") data.Write(b,p+8,n);
                p+=n+12;
            }
            Inflate(data.GetBuffer(),0,(int)data.Length,rows);
        }
        byte[] lut=new byte[65536];
        for(int i=0;i<lut.Length;i++) lut[i]=Echo((reference+i*binary)*decimalScale);
        g.cells=new byte[checked(g.width*g.height)];
        int stride=2*g.width+1;
        for(int y=0;y<g.height;y++) {
            int start=y*stride+1, filter=rows[start-1];
            if(filter>4) throw new InvalidDataException("PNG filter");
            if(filter!=0) for(int i=0;i<stride-1;i++) {
                int p=start+i,a=i<2?0:rows[p-2],c=i<2||y==0?0:rows[p-2-stride],up=y==0?0:rows[p-stride];
                int pred=a;
                if(filter==2) pred=up;
                if(filter==3) pred=(a+up)/2;
                if(filter==4) {
                    int t=a+up-c,da=Math.Abs(t-a),db=Math.Abs(t-up),dc=Math.Abs(t-c);
                    pred=da<=db&&da<=dc?a:db<=dc?up:c;
                }
                rows[p]=unchecked((byte)(rows[p]+pred));
            }
            for(int x=0;x<g.width;x++) g.cells[y*g.width+x]=lut[U16(rows,start+2*x)];
        }
        return g;
    }
    public static RadarGrid Europe(byte[] b) {
        if(b[0]!=73 || b[1]!=73 || BitConverter.ToUInt16(b,2)!=42) throw new InvalidDataException("Expected little-endian TIFF");
        int dir=BitConverter.ToInt32(b,4);
        var tags=new Dictionary<int,int>();
        for(int i=0;i<BitConverter.ToUInt16(b,dir);i++) {
            int p=dir+2+i*12;tags[BitConverter.ToUInt16(b,p)]=BitConverter.ToInt32(b,p+8);
        }
        if(tags[259]!=8 || tags[277]!=2 || tags[317]!=1 || tags[258]!=0x00200020 || tags[339]!=0x00030003 || tags[284]!=1)
            throw new InvalidDataException("Unknown OPERA TIFF layout");
        int scale=tags[33550],origin=tags[33922],paramsAt=tags[34736];
        double[] expected={55,10,1950000,-2100000,298.257223563,6378137};
        for(int i=0;i<expected.Length;i++) if(Math.Abs(BitConverter.ToDouble(b,paramsAt+8*i)-expected[i])>.0001)
            throw new InvalidDataException("OPERA projection changed");
        var g=new RadarGrid{width=tags[256],height=tags[257],projection="opera-laea",
            dx=BitConverter.ToDouble(b,scale),dy=BitConverter.ToDouble(b,scale+8),
            west=BitConverter.ToDouble(b,origin+24),north=BitConverter.ToDouble(b,origin+32)};
        g.cells=new byte[checked(g.width*g.height)];
        int tw=tags[322],th=tags[323],tile=0;
        byte[] values=new byte[checked(tw*th*8)];
        for(int y=0;y<g.height;y+=th) for(int x=0;x<g.width;x+=tw,tile++) {
            int offset=BitConverter.ToInt32(b,tags[324]+tile*4),size=BitConverter.ToInt32(b,tags[325]+tile*4);
            Inflate(b,offset,size,values);
            for(int row=0;row<Math.Min(th,g.height-y);row++) for(int col=0;col<Math.Min(tw,g.width-x);col++)
                g.cells[(y+row)*g.width+x+col]=Echo(BitConverter.ToSingle(values,8*(row*tw+col)));
        }
        return g;
    }
    public byte[] Reduced(int step) {
        int w=(width+step-1)/step,h=(height+step-1)/step;
        var reduced=new byte[w*h];
        for(int y=0;y<height;y++) {
            int row=y*width,dst=(y/step)*w;
            for(int x=0;x<width;x++) {
                int ix=dst+x/step; byte v=cells[row+x];if(v>reduced[ix]) reduced[ix]=v;
            }
        }
        return reduced;
    }
    public static string Packed(byte[] data) {
        using(var ms=new MemoryStream()) {
            using(var z=new GZipStream(ms,CompressionLevel.Fastest,true)) z.Write(data,0,data.Length);
            return Convert.ToBase64String(ms.ToArray());
        }
    }
}
