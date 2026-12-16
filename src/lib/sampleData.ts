import type { Exam, ExamQuestion } from '../types/exam';

export const ATTACHED_LJK_SAMPLE_PATH =
  '/assets/aistudio/WhatsApp_Image_2026-12-10_at_08.25.02_eeea59ab.jpeg';

const SAMPLE_MC_KEYS = [
  'C', 'A', 'D', 'B', 'E', 'A', 'C', 'D', 'B', 'E',
  'B', 'D', 'A', 'E', 'C', 'D', 'B', 'A', 'C', 'E',
  'A', 'C', 'B', 'D', 'E', 'C', 'A', 'D', 'B', 'E',
  'D', 'B', 'C', 'A', 'E',
];

const SAMPLE_MATCH_KEYS = ['E', 'B', 'D', 'C', 'A'];

export const SAMPLE_EXAM: Exam = {
  id: 'exam_asas_ma_biologi',
  ownerId: 'local_demo',
  title: 'Asesmen Sumatif Akhir Semester (ASAS) Gasal',
  subject: 'Biologi',
  teacherName: 'Ibu Siti Aminah, S.Pd.',
  gradeLevel: '11',
  className: 'XI IPA 2',
  schoolName: 'Madrasah Aliyah Negeri 1',
  passingScore: 75,
  mcOptionsCount: 5,
  matchingOptionsCount: 11, // A-K
  questions: [
    ...SAMPLE_MC_KEYS.map((key, idx): ExamQuestion => ({
      id: `mc_${idx + 1}`,
      number: idx + 1,
      type: 'multiple_choice',
      prompt: `Pilihan Ganda No. ${idx + 1}`,
      maxScore: 1,
      correctAnswer: key,
    })),
    ...SAMPLE_MATCH_KEYS.map((key, idx): ExamQuestion => ({
      id: `match_${idx + 1}`,
      number: idx + 1,
      type: 'matching',
      prompt: `Menjodohkan No. ${idx + 1}`,
      matchingLeft: `Premis ${idx + 1}`,
      maxScore: 3,
      correctAnswer: key,
    })),
    {
      id: 'essay_1',
      number: 1,
      type: 'essay',
      prompt:
        'Jelaskan perbedaan utama respirasi aerob dan anaerob dilihat dari kebutuhan oksigen dan jumlah ATP yang dihasilkan!',
      maxScore: 25,
      correctAnswer:
        'Respirasi aerob membutuhkan oksigen bebas (O2) dan menghasilkan 36-38 ATP per molekul glukosa, sedangkan respirasi anaerob berlangsung tanpa oksigen dan hanya menghasilkan 2 ATP.',
      rubricNotes: 'Kebutuhan O2 (10 poin), Perbandingan ATP (15 poin).',
    },
    {
      id: 'essay_2',
      number: 2,
      type: 'essay',
      prompt:
        'Mengapa suhu terlalu tinggi di atas suhu optimum dapat menurunkan laju kerja enzim?',
      maxScore: 25,
      correctAnswer:
        'Suhu tinggi menyebabkan denaturasi protein enzim sehingga struktur sisi aktif berubah dan tidak dapat mengikat substrat.',
      rubricNotes: 'Denaturasi protein (15 poin), perubahan sisi aktif (10 poin).',
    },
  ],
};

export function generateSampleLjkSheetDataUrl(
  exam: Exam,
  variant: 'high' | 'review'
): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#fcfbf7';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header mirroring the official Madrasah Aliyah ASAS Lembar Jawab
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(exam.title.toUpperCase(), canvas.width / 2, 75);
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(
    (exam.schoolName || 'MADRASAH ALIYAH').toUpperCase(),
    canvas.width / 2,
    106
  );
  ctx.font = '18px sans-serif';
  ctx.fillText('LEMBAR JAWAB', canvas.width / 2, 148);

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(70, 122);
  ctx.lineTo(1170, 122);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(70, 160);
  ctx.lineTo(1170, 160);
  ctx.stroke();

  // Biodata block
  ctx.textAlign = 'left';
  const studentName =
    variant === 'high' ? 'Rania Putri Maharani' : 'Dimas Pratama Putra';
  const studentNis = variant === 'high' ? '26-11-042' : '26-11-019';

  ctx.font = '18px sans-serif';
  ctx.fillStyle = '#1e293b';
  ctx.fillText('Nama Peserta   :', 75, 195);
  ctx.fillText('Nama Sekolah   :', 75, 228);
  ctx.fillText('Nomor Peserta  :', 75, 261);

  ctx.fillText('Mata Pelajaran :', 650, 195);
  ctx.fillText('Kelas          :', 650, 228);
  ctx.fillText('Hari/Tanggal   :', 650, 261);

  ctx.fillStyle = '#1d4ed8';
  ctx.font = 'italic 20px serif';
  ctx.fillText(studentName, 240, 195);
  ctx.fillText(exam.schoolName || 'MAN 1', 240, 228);
  ctx.fillText(studentNis, 240, 261);
  ctx.fillText(exam.subject, 815, 195);
  ctx.fillText(`${exam.gradeLevel} (${exam.className})`, 815, 228);
  ctx.fillText('Kamis, 10 Des 2026', 815, 261);

  ctx.strokeStyle = '#334155';
  ctx.beginPath();
  ctx.moveTo(70, 282);
  ctx.lineTo(1170, 282);
  ctx.stroke();

  // Section I: PILIHAN GANDA Grid
  const mcQuestions = exam.questions.filter((q) => q.type === 'multiple_choice');
  const mcOpts = exam.mcOptionsCount === 4 ? ['A', 'B', 'C', 'D'] : ['A', 'B', 'C', 'D', 'E'];

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 19px sans-serif';
  ctx.fillText('I. PILIHAN GANDA', 75, 318);

  const cellW = 36;
  const cellH = 34;
  const numW = 42;
  const blockW = numW + mcOpts.length * cellW;
  const colGap = 32;

  mcQuestions.slice(0, 40).forEach((q, idx) => {
    const colBlock = Math.floor(idx / 10);
    const rowInBlock = idx % 10;
    const x0 = 75 + colBlock * (blockW + colGap);
    const y0 = 336 + rowInBlock * cellH;

    // Number cell
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x0, y0, numW, cellH);
    ctx.fillStyle = '#0f172a';
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(q.number), x0 + numW / 2, y0 + 23);

    // Pick simulated student choice
    const keyUpper = q.correctAnswer.trim().toUpperCase();
    let chosen = keyUpper;
    if (variant === 'review' && idx % 4 === 1) {
      chosen = mcOpts[(mcOpts.indexOf(keyUpper) + 1) % mcOpts.length];
    } else if (variant === 'high' && idx === 12) {
      chosen = mcOpts[(mcOpts.indexOf(keyUpper) + 2) % mcOpts.length];
    }

    mcOpts.forEach((opt, optIdx) => {
      const cx = x0 + numW + optIdx * cellW;
      ctx.strokeStyle = '#334155';
      ctx.strokeRect(cx, y0, cellW, cellH);
      ctx.fillStyle = '#334155';
      ctx.font = '16px sans-serif';
      ctx.fillText(opt, cx + cellW / 2, y0 + 23);

      if (opt === chosen) {
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cx + 6, y0 + 6);
        ctx.lineTo(cx + cellW - 6, y0 + cellH - 6);
        ctx.moveTo(cx + cellW - 6, y0 + 6);
        ctx.lineTo(cx + 6, y0 + cellH - 6);
        ctx.stroke();
      }
    });
  });

  // Section II: MENJODOHKAN Matrix
  const matchQuestions = exam.questions.filter((q) => q.type === 'matching');
  const matchCount = Math.min(15, Math.max(4, exam.matchingOptionsCount || 11));
  const matchCols = Array.from({ length: matchCount }, (_, i) =>
    String.fromCharCode(65 + i)
  );

  let currentY = 720;
  if (matchQuestions.length > 0) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 19px sans-serif';
    ctx.fillText('II. MENJODOHKAN', 75, currentY);
    currentY += 18;

    const mCellW = Math.min(46, Math.floor(1020 / (matchCols.length + 1)));
    const mCellH = 36;

    // Header row
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(75, currentY, 48, mCellH);
    ctx.textAlign = 'center';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('No.', 75 + 24, currentY + 24);

    matchCols.forEach((letter, cIdx) => {
      const mx = 75 + 48 + cIdx * mCellW;
      ctx.strokeRect(mx, currentY, mCellW, mCellH);
      ctx.fillText(letter, mx + mCellW / 2, currentY + 24);
    });
    currentY += mCellH;

    matchQuestions.slice(0, 10).forEach((q, rIdx) => {
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(75, currentY, 48, mCellH);
      ctx.fillStyle = '#0f172a';
      ctx.font = '16px sans-serif';
      ctx.fillText(String(q.number), 75 + 24, currentY + 24);

      const keyLetter = q.correctAnswer.trim().toUpperCase();
      const chosen =
        variant === 'review' && rIdx === 1
          ? matchCols[(matchCols.indexOf(keyLetter) + 2) % matchCols.length]
          : keyLetter;

      matchCols.forEach((letter, cIdx) => {
        const mx = 75 + 48 + cIdx * mCellW;
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(mx, currentY, mCellW, mCellH);

        if (letter === chosen) {
          ctx.strokeStyle = '#dc2626';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(mx + 8, currentY + 7);
          ctx.lineTo(mx + mCellW - 8, currentY + mCellH - 7);
          ctx.moveTo(mx + mCellW - 8, currentY + 7);
          ctx.lineTo(mx + 8, currentY + mCellH - 7);
          ctx.stroke();
        }
      });
      currentY += mCellH;
    });
  }

  // Section III: ESSAY
  const essayQuestions = exam.questions.filter((q) => q.type === 'essay');
  if (essayQuestions.length > 0) {
    currentY += 42;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 19px sans-serif';
    ctx.fillText('III. ESSAY', 75, currentY);
    currentY += 22;

    // Dotted lines
    for (let l = 0; l < 11; l++) {
      const ly = currentY + l * 46;
      if (ly > 1680) break;
      ctx.strokeStyle = '#94a3b8';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(75, ly);
      ctx.lineTo(1165, ly);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.fillStyle = '#1d4ed8';
    ctx.font = 'italic 20px serif';
    const sampleEssayLines =
      variant === 'high'
        ? [
            '1. Respirasi aerob membutuhkan oksigen bebas (O2) dan menghasilkan 36-38 ATP',
            '   per glukosa, sedangkan respirasi anaerob tanpa oksigen hanya menghasilkan 2 ATP.',
            '2. Suhu yang terlalu tinggi merusak struktur protein enzim (denaturasi) sehingga',
            '   bentuk sisi aktif berubah dan tidak bisa mengikat substrat lagi.',
          ]
        : [
            '1. Respirasi aerob memakai oksigen menghasilkan banyak ATP, sedangkan anaerob',
            '   tidak memakai oksigen.',
            '2. Suhu terlalu tinggi membuat enzim rusak (denaturasi).',
          ];

    sampleEssayLines.forEach((line, i) => {
      const ly = currentY + 40 + i * 46;
      if (ly < 1680) {
        ctx.fillText(line, 85, ly);
      }
    });
  }

  return canvas.toDataURL('image/jpeg', 0.92);
}
