import { Document, Packer, Paragraph, TextRun, AlignmentType, TabStopType, TabStopPosition } from "docx";
import { saveAs } from "file-saver";

const safe = v => v || "................................";
export async function generateLostReceiptLetter(c, managerName) {
  const date = new Date().toLocaleDateString("id-ID", {day:"2-digit", month:"long", year:"numeric"});
  const p = (text, opts={}) => new Paragraph({children:[new TextRun({text, font:"Arial", size:24})], spacing:{after:opts.after ?? 180}, alignment:opts.align ?? AlignmentType.LEFT});
  const doc = new Document({sections:[{properties:{page:{size:{width:11906,height:16838}, margin:{top:1440,right:1440,bottom:1440,left:1440}}}, children:[
    new Paragraph({alignment:AlignmentType.CENTER, spacing:{after:400}, children:[new TextRun({text:"SURAT PERNYATAAN", bold:true, font:"Arial", size:28})]}),
    p("Yang bertanda tangan dibawah ini :"),
    p(`Nama                         : ${safe(c.full_name)}`),
    p(`Tempat / Tgl Lahir       : ${safe(c.birth_place)} / ${safe(c.birth_date)}`),
    p(`Pekerjaan                  : ${safe(c.occupation)}`),
    p(`Alamat                       : ${safe(c.address)}`, {after:420}),
    new Paragraph({alignment:AlignmentType.JUSTIFIED, spacing:{after:260}, children:[new TextRun({text:`Menyatakan dengan sebenarnya bahwa 1 (satu) Kwitansi putih No. ${safe(c.receipt_no)} telah hilang dan sampai saat ini belum ditemukan. Apabila kwitansi tersebut ditemukan kembali maka sudah tidak berlaku lagi dan saya bertanggung jawab terhadap hal tersebut. Saya juga menyatakan melepaskan PT. Medan Oriental Stars dari segala risiko dan konsekuensi hukum serta tanggung jawab hukum dari hilang atau tercecernya kwitansi tersebut di atas. Saya mohon untuk ${safe(c.yellow_action)} pada kwitansi kuning dan biru menjadi ${safe(c.blue_action)}.`, font:"Arial", size:24})]}),
    new Paragraph({alignment:AlignmentType.JUSTIFIED, spacing:{after:500}, children:[new TextRun({text:"Demikianlah surat pernyataan ini saya buat dengan sebenar-benarnya dan dapat dipergunakan sebagaimana mestinya.", font:"Arial", size:24})]}),
    p(`Medan, ${date}`, {after:360}),
    new Paragraph({children:[new TextRun({text:"Hormat Saya,", font:"Arial", size:24}), new TextRun({text:"\\t\\t\\t\\t\\t\\tDiketahui Oleh,", font:"Arial", size:24})], spacing:{after:900}}),
    p("Materai 10.000", {after:700}),
    new Paragraph({children:[new TextRun({text:`(${safe(c.full_name)})`, font:"Arial", size:24}), new TextRun({text:`\\t\\t\\t\\t(${safe(managerName)})`, font:"Arial", size:24})]}),
    new Paragraph({children:[new TextRun({text:"\\t\\t\\t\\t\\t\\tSales Manager", font:"Arial", size:24})]})
  ]}]});
  const blob = await Packer.toBlob(doc);
  saveAs(blob, `Surat_Pernyataan_Kwitansi_Hilang_${(c.full_name||"Customer").replace(/\\s+/g,"_")}.docx`);
}
export function printCustomerSummary(c) {
  const w = window.open("", "_blank");
  if (!w) { alert("Izinkan pop-up untuk mencetak PDF."); return; }
  const esc = s => String(s || "-").replace(/[&<>"]/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]));
  w.document.write(`<html><head><title>Data Pelanggan</title><style>body{font:14px Arial;padding:35px}h2{text-align:center}table{width:100%;border-collapse:collapse}td{padding:9px;border-bottom:1px solid #ddd}td:first-child{width:32%;font-weight:bold}</style></head><body><h2>DATA PELANGGAN<br>PT MEDAN ORIENTAL STARS | AMPLAS</h2><table>${[["Nama",c.full_name],["NIK",c.nik],["Tempat lahir",c.birth_place],["Tanggal lahir",c.birth_date],["Pekerjaan",c.occupation],["Alamat",c.address],["Telepon",c.phone],["Email",c.email],["Sales",c.sales_name]].map(r=>`<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join("")}</table><script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
}
