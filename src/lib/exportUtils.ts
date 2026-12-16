import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  Exam,
  ExamQuestion,
  GradeLevel,
  QuestionType,
  StudentSubmission,
} from '../types/exam';

function sanitizeFilename(name: string): string {
  return (
    name
      .replace(/[^a-zA-Z0-9_\- ]/g, '')
      .trim()
      .replace(/\s+/g, '_') || 'Laporan_Nilai'
  );
}

function safeExcelCell(val: string | number): string | number {
  if (typeof val === 'number') return val;
  const trimmed = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

export interface ParsedExamKeyImport {
  title: string;
  subject: string;
  teacherName: string;
  gradeLevel: GradeLevel;
  className: string;
  schoolName: string;
  passingScore: number;
  mcOptionsCount: 4 | 5;
  matchingOptionsCount: number;
  questions: ExamQuestion[];
  warnings: string[];
}

export function exportAnswerKeyTemplateToExcel(sourceExam?: Exam) {
  const wb = XLSX.utils.book_new();

  const metaRows: (string | number)[][] = [
    ['TEMPLATE KUNCI JAWABAN KOREKTORAI', 'Isi kolom nilai di sebelah kanan'],
    [
      'Judul Ujian',
      safeExcelCell(
        sourceExam?.title || 'Asesmen Sumatif Akhir Semester (ASAS)'
      ),
    ],
    ['Mata Pelajaran', safeExcelCell(sourceExam?.subject || 'Biologi')],
    [
      'Guru Pengampu',
      safeExcelCell(sourceExam?.teacherName || 'Ibu Siti Aminah, S.Pd.'),
    ],
    ['Tingkat Kelas (10/11/12)', safeExcelCell(sourceExam?.gradeLevel || '11')],
    ['Rombel / Nama Kelas', safeExcelCell(sourceExam?.className || 'XI IPA 1')],
    [
      'Sekolah / Madrasah',
      safeExcelCell(sourceExam?.schoolName || 'Madrasah Aliyah Negeri 1'),
    ],
    ['KKM (%)', sourceExam?.passingScore ?? 75],
    ['Opsi Pilihan Ganda (4 atau 5)', sourceExam?.mcOptionsCount ?? 5],
    [
      'Jumlah Kolom Menjodohkan (4-20)',
      sourceExam?.matchingOptionsCount ?? 11,
    ],
  ];

  const wsMeta = XLSX.utils.aoa_to_sheet(metaRows);
  wsMeta['!cols'] = [{ wch: 34 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, wsMeta, 'Informasi Ujian');

  const keyHeader = [
    'No. Soal',
    'Jenis Soal',
    'Kunci Jawaban',
    'Bobot Poin',
    'Teks Soal / Premis (Opsional)',
    'Rubrik Penilaian (Khusus Essay, Opsional)',
  ];

  const keyRows: (string | number)[][] = sourceExam
    ? sourceExam.questions.map((q) => {
        const typeLabel =
          q.type === 'multiple_choice'
            ? 'Pilihan Ganda'
            : q.type === 'matching'
              ? 'Menjodohkan'
              : 'Essay';
        return [
          q.number,
          typeLabel,
          safeExcelCell(q.correctAnswer),
          q.maxScore,
          safeExcelCell(
            q.type === 'matching' && q.matchingLeft ? q.matchingLeft : q.prompt
          ),
          safeExcelCell(q.rubricNotes || ''),
        ];
      })
    : [
        [1, 'Pilihan Ganda', 'A', 2, 'Contoh soal pilihan ganda no. 1', ''],
        [2, 'Pilihan Ganda', 'C', 2, 'Contoh soal pilihan ganda no. 2', ''],
        [3, 'Pilihan Ganda', 'E', 2, 'Contoh soal pilihan ganda no. 3', ''],
        [1, 'Menjodohkan', 'E', 4, 'Premis menjodohkan no. 1', ''],
        [2, 'Menjodohkan', 'B', 4, 'Premis menjodohkan no. 2', ''],
        [
          1,
          'Essay',
          'Jelaskan inti konsep sesuai materi pelajaran.',
          20,
          'Tuliskan perbedaan utama konsep A dan B!',
          'Konsep A (10 poin), Konsep B (10 poin)',
        ],
      ];

  const wsKeys = XLSX.utils.aoa_to_sheet([keyHeader, ...keyRows]);
  wsKeys['!cols'] = [
    { wch: 10 },
    { wch: 16 },
    { wch: 34 },
    { wch: 12 },
    { wch: 40 },
    { wch: 38 },
  ];
  XLSX.utils.book_append_sheet(wb, wsKeys, 'Kunci Jawaban');

  const guideRows = [
    ['PANDUAN PENGISIAN TEMPLATE KUNCI JAWABAN'],
    ['1. Jangan mengubah nama sheet "Informasi Ujian" dan "Kunci Jawaban".'],
    [
      '2. Pada sheet "Informasi Ujian", ubah isi pada kolom kedua (kolom B) sesuai paket ujian yang akan dibuat.',
    ],
    [
      '3. Pada sheet "Kunci Jawaban", isi kolom "Jenis Soal" dengan salah satu nilai: Pilihan Ganda, Menjodohkan, atau Essay.',
    ],
    [
      '4. Untuk Pilihan Ganda isi Kunci Jawaban dengan huruf tunggal (A-D atau A-E). Untuk Menjodohkan isi dengan huruf kolom LJK (misal A-K).',
    ],
    [
      '5. Untuk Essay isi Kunci Jawaban dengan poin kunci jawaban dan lengkapi kolom Rubrik Penilaian jika ada.',
    ],
    [
      '6. Maksimal 100 butir soal per paket ujian. Setelah selesai, unggah file .xlsx ini di Panel Admin -> Impor Kunci Excel.',
    ],
  ];
  const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 92 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Panduan Pengisian');

  const filePrefix = sourceExam
    ? `${sanitizeFilename(sourceExam.subject)}_${sanitizeFilename(sourceExam.title)}_Kunci`
    : 'Template_Kunci_Jawaban_KorektorAI';

  XLSX.writeFile(wb, `${filePrefix}.xlsx`);
}

function normalizeImportedQuestionType(raw: string): QuestionType | null {
  const clean = raw.trim().toLowerCase();
  if (
    clean === 'pilihan ganda' ||
    clean === 'pg' ||
    clean === 'multiple_choice' ||
    clean === 'multiple choice'
  ) {
    return 'multiple_choice';
  }
  if (
    clean === 'menjodohkan' ||
    clean === 'jd' ||
    clean === 'jodoh' ||
    clean === 'matching'
  ) {
    return 'matching';
  }
  if (clean === 'essay' || clean === 'uraian' || clean === 'es') {
    return 'essay';
  }
  return null;
}

export async function parseAnswerKeyExcelFile(
  file: File
): Promise<ParsedExamKeyImport> {
  const MAX_SIZE_BYTES = 5 * 1024 * 1024;
  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.xls')) {
    throw new Error(
      'Format file harus berupa Excel (.xlsx atau .xls) sesuai template.'
    );
  }
  if (file.size === 0 || file.size > MAX_SIZE_BYTES) {
    throw new Error('Ukuran file Excel tidak valid (maksimal 5 MB).');
  }

  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });

  if (!wb.SheetNames.length) {
    throw new Error('File Excel kosong dan tidak memiliki worksheet.');
  }

  // Locate metadata sheet
  const metaSheetName =
    wb.SheetNames.find((n) => n.toLowerCase().includes('informasi')) ||
    (wb.SheetNames.length >= 2 ? wb.SheetNames[0] : undefined);

  const metaMap = new Map<string, string>();
  if (metaSheetName) {
    const metaRows = XLSX.utils.sheet_to_json<(string | number)[]>(
      wb.Sheets[metaSheetName],
      { header: 1, defval: '' }
    );
    for (const row of metaRows) {
      if (!Array.isArray(row) || row.length < 2) continue;
      const k = String(row[0] ?? '').trim().toLowerCase();
      const v = String(row[1] ?? '').trim();
      if (k) metaMap.set(k, v);
    }
  }

  const getMeta = (...keys: string[]) => {
    for (const [mk, mv] of metaMap.entries()) {
      if (keys.some((k) => mk.includes(k))) return mv;
    }
    return '';
  };

  // Locate answer keys sheet
  const keysSheetName =
    wb.SheetNames.find(
      (n) =>
        n.toLowerCase().includes('kunci') || n.toLowerCase().includes('soal')
    ) ||
    (wb.SheetNames.length >= 2 ? wb.SheetNames[1] : wb.SheetNames[0]);

  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    wb.Sheets[keysSheetName],
    { defval: '' }
  );

  if (!rawRows.length) {
    throw new Error(
      `Sheet "${keysSheetName}" tidak memiliki baris data kunci jawaban.`
    );
  }

  const warnings: string[] = [];
  const questions: ExamQuestion[] = [];
  const mcCounter = { count: 0 };
  const matchCounter = { count: 0 };
  const essayCounter = { count: 0 };

  const rawMcOpts = Number(getMeta('opsi pilihan ganda', 'opsi pg'));
  const mcOptionsCount: 4 | 5 = rawMcOpts === 4 ? 4 : 5;
  const rawMatchCols = Number(getMeta('kolom menjodohkan', 'kolom'));
  const matchingOptionsCount =
    Number.isFinite(rawMatchCols) && rawMatchCols >= 4 && rawMatchCols <= 20
      ? Math.round(rawMatchCols)
      : 11;

  const stamp = Date.now();

  rawRows.forEach((rowObj, rowIndex) => {
    if (questions.length >= 100) return;

    const entries = Object.entries(rowObj).map(([k, v]) => [
      k.trim().toLowerCase(),
      String(v ?? '').trim(),
    ]);
    const pick = (...colKeys: string[]) => {
      for (const [k, v] of entries) {
        if (colKeys.some((ck) => k.includes(ck))) return v;
      }
      return '';
    };

    const rawType = pick('jenis', 'type', 'bagian');
    const qType = normalizeImportedQuestionType(rawType);
    const rawKey = pick('kunci', 'jawaban', 'answer');

    // Skip empty trailing rows
    if (!rawType && !rawKey) return;

    if (!qType) {
      warnings.push(
        `Baris ${rowIndex + 2}: Jenis soal "${rawType || '-'}" tidak dikenali dan dilewati.`
      );
      return;
    }

    const rawNum = Number(pick('no', 'nomor', 'number'));
    let qNumber = Number.isFinite(rawNum) && rawNum >= 1 ? Math.round(rawNum) : 0;
    if (qType === 'multiple_choice') {
      mcCounter.count += 1;
      if (!qNumber) qNumber = mcCounter.count;
    } else if (qType === 'matching') {
      matchCounter.count += 1;
      if (!qNumber) qNumber = matchCounter.count;
    } else {
      essayCounter.count += 1;
      if (!qNumber) qNumber = essayCounter.count;
    }

    const rawScore = Number(pick('bobot', 'poin', 'score'));
    const maxScore =
      Number.isFinite(rawScore) && rawScore > 0
        ? Math.min(1000, Number(rawScore.toFixed(2)))
        : qType === 'essay'
          ? 10
          : 2;

    let cleanAnswer = rawKey.slice(0, 2000);
    if (qType === 'multiple_choice') {
      const letter = cleanAnswer.toUpperCase().replace(/[^A-E]/g, '').slice(0, 1);
      if (!letter || (mcOptionsCount === 4 && letter === 'E')) {
        cleanAnswer = letter === 'E' ? 'D' : 'A';
        warnings.push(
          `PG No.${qNumber}: Kunci "${rawKey}" disesuaikan menjadi "${cleanAnswer}".`
        );
      } else {
        cleanAnswer = letter;
      }
    } else if (qType === 'matching') {
      const letter = cleanAnswer.toUpperCase().replace(/[^A-T]/g, '').slice(0, 1);
      const maxCharCode = 64 + matchingOptionsCount;
      if (letter && letter.charCodeAt(0) <= maxCharCode) {
        cleanAnswer = letter;
      } else if (!cleanAnswer) {
        cleanAnswer = 'A';
        warnings.push(
          `Menjodohkan No.${qNumber}: Kunci kosong, diisi default "A".`
        );
      }
    } else if (!cleanAnswer) {
      cleanAnswer = 'Lihat rubrik penilaian.';
    }

    const promptText = pick('teks soal', 'soal', 'premis', 'prompt').slice(
      0,
      1000
    );
    const rubricText = pick('rubrik', 'catatan', 'rubric').slice(0, 1000);

    const prefix =
      qType === 'multiple_choice'
        ? 'mc'
        : qType === 'matching'
          ? 'match'
          : 'essay';

    questions.push({
      id: `${prefix}_${stamp}_${questions.length + 1}`,
      number: qNumber,
      type: qType,
      prompt:
        promptText ||
        (qType === 'multiple_choice'
          ? `Pilihan Ganda No. ${qNumber}`
          : qType === 'matching'
            ? `Menjodohkan No. ${qNumber}`
            : `Pertanyaan Essay No. ${qNumber}`),
      maxScore,
      correctAnswer: cleanAnswer,
      matchingLeft:
        qType === 'matching' ? promptText || `Premis ${qNumber}` : '',
      rubricNotes: qType === 'essay' ? rubricText : '',
    });
  });

  if (rawRows.length > 100) {
    warnings.push('Maksimal 100 butir soal per paket ujian; soal selebihnya dipotong.');
  }

  if (questions.length === 0) {
    throw new Error(
      'Tidak ditemukan butir kunci jawaban yang valid di file Excel. Pastikan menggunakan format kolom Template Kunci Jawaban.'
    );
  }

  const rawGrade = getMeta('tingkat', 'grade');
  const gradeLevel: GradeLevel =
    rawGrade.includes('10') || rawGrade.toUpperCase() === 'X'
      ? '10'
      : rawGrade.includes('12') || rawGrade.toUpperCase() === 'XII'
        ? '12'
        : '11';

  const rawPassing = Number(getMeta('kkm'));
  const passingScore =
    Number.isFinite(rawPassing) && rawPassing >= 0 && rawPassing <= 100
      ? Math.round(rawPassing)
      : 75;

  return {
    title:
      getMeta('judul').slice(0, 150) ||
      file.name.replace(/\.(xlsx|xls)$/i, '').slice(0, 150) ||
      'Paket Ujian Impor Excel',
    subject: getMeta('mata pelajaran', 'mapel').slice(0, 80) || 'Mata Pelajaran',
    teacherName: getMeta('guru').slice(0, 100),
    gradeLevel,
    className: getMeta('rombel', 'nama kelas').slice(0, 60) || `Kelas ${gradeLevel}`,
    schoolName: getMeta('sekolah', 'madrasah').slice(0, 120),
    passingScore,
    mcOptionsCount,
    matchingOptionsCount,
    questions,
    warnings,
  };
}

export function exportExamResultsToExcel(
  exam: Exam,
  submissions: StudentSubmission[]
) {
  const wb = XLSX.utils.book_new();

  const avgPercent =
    submissions.length > 0
      ? Number(
          (
            submissions.reduce((acc, s) => acc + s.percentage, 0) /
            submissions.length
          ).toFixed(1)
        )
      : 0;
  const passedCount = submissions.filter((s) => s.passed).length;

  const summaryHeader = [
    ['REKAP NILAI KESELURUHAN SISWA'],
    ['Nama Mata Pelajaran', safeExcelCell(exam.subject)],
    ['Judul Ujian / Asesmen', safeExcelCell(exam.title)],
    ['Guru Pengampu', safeExcelCell(exam.teacherName || '-')],
    ['Tingkat / Kelas', safeExcelCell(`Kelas ${exam.gradeLevel} (${exam.className})`)],
    ['Sekolah / Madrasah', safeExcelCell(exam.schoolName || '-')],
    ['KKM (%)', exam.passingScore],
    ['Jumlah Siswa', submissions.length],
    ['Rata-rata Nilai Akhir (%)', avgPercent],
    ['Ketuntasan KKM', `${passedCount} dari ${submissions.length} siswa`],
    ['Tanggal Ekspor', new Date().toLocaleString('id-ID')],
    [],
    [
      'No',
      'Nama Siswa',
      'Nama Mata Pelajaran',
      'Kelas',
      'PG Benar',
      'Skor PG',
      'Menjodohkan Benar',
      'Skor Menjodohkan',
      'Skor Essay',
      'Total Poin',
      'Maks Poin',
      'Nilai Akhir',
      'Status KKM',
      'Edit Manual (Soal)',
      'Ringkasan Analisis AI',
    ],
  ];

  const rows = submissions.map((s, idx) => {
    const mcTotal = s.answers.filter((a) => a.type === 'multiple_choice').length;
    const mcCorrect = s.answers.filter(
      (a) => a.type === 'multiple_choice' && a.isCorrect
    ).length;
    const matchTotal = s.answers.filter((a) => a.type === 'matching').length;
    const matchCorrect = s.answers.filter(
      (a) => a.type === 'matching' && a.isCorrect
    ).length;

    return [
      idx + 1,
      safeExcelCell(s.studentName),
      safeExcelCell(exam.subject),
      safeExcelCell(s.className || `Kelas ${exam.gradeLevel} (${exam.className})`),
      `${mcCorrect}/${mcTotal}`,
      s.mcScore,
      `${matchCorrect}/${matchTotal}`,
      s.matchingScore,
      s.essayScore,
      s.totalScore,
      s.maxTotalScore,
      s.percentage,
      s.passed ? 'TUNTAS' : 'BELUM TUNTAS',
      s.manualOverrideCount,
      safeExcelCell(s.aiSummary),
    ];
  });

  const wsSummary = XLSX.utils.aoa_to_sheet([...summaryHeader, ...rows]);
  wsSummary['!cols'] = [
    { wch: 5 },
    { wch: 26 },
    { wch: 20 },
    { wch: 16 },
    { wch: 12 },
    { wch: 10 },
    { wch: 18 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 15 },
    { wch: 16 },
    { wch: 48 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Rekap Keseluruhan');

  // Sheet 2: Detail Per Soal
  const detailRows: (string | number)[][] = [
    [
      'Nama Siswa',
      'Mata Pelajaran',
      'Kelas',
      'No. Soal',
      'Bagian Soal',
      'Kunci Jawaban',
      'Jawaban Siswa (Hasil Scan)',
      'Skor Awal AI',
      'Skor Akhir',
      'Bobot Maks',
      'Status Koreksi',
      'Diedit Manual',
      'Catatan AI / Guru',
    ],
  ];

  for (const sub of submissions) {
    for (const ans of sub.answers) {
      const tipeLabel =
        ans.type === 'multiple_choice'
          ? 'Pilihan Ganda'
          : ans.type === 'matching'
            ? 'Menjodohkan'
            : 'Essay';
      detailRows.push([
        safeExcelCell(sub.studentName),
        safeExcelCell(exam.subject),
        safeExcelCell(sub.className || exam.className),
        ans.number,
        tipeLabel,
        safeExcelCell(ans.correctAnswer),
        safeExcelCell(ans.studentAnswer),
        ans.aiScore,
        ans.score,
        ans.maxScore,
        ans.isCorrect ? 'Benar / Memenuhi' : 'Salah / Kurang',
        ans.isManuallyEdited ? 'Ya' : 'Tidak',
        safeExcelCell(
          ans.teacherNote
            ? `${ans.aiReason} | Catatan Guru: ${ans.teacherNote}`
            : ans.aiReason
        ),
      ]);
    }
  }

  const wsDetail = XLSX.utils.aoa_to_sheet(detailRows);
  wsDetail['!cols'] = [
    { wch: 22 },
    { wch: 18 },
    { wch: 14 },
    { wch: 9 },
    { wch: 15 },
    { wch: 24 },
    { wch: 32 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 18 },
    { wch: 13 },
    { wch: 44 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Detail Per Soal');

  XLSX.writeFile(
    wb,
    `${sanitizeFilename(exam.subject)}_${sanitizeFilename(exam.title)}_Rekap_Keseluruhan.xlsx`
  );
}

export function exportSingleSubmissionToExcel(
  exam: Exam,
  submission: StudentSubmission
) {
  const wb = XLSX.utils.book_new();
  const mcTotal = submission.answers.filter(
    (a) => a.type === 'multiple_choice'
  ).length;
  const mcCorrect = submission.answers.filter(
    (a) => a.type === 'multiple_choice' && a.isCorrect
  ).length;
  const matchTotal = submission.answers.filter(
    (a) => a.type === 'matching'
  ).length;
  const matchCorrect = submission.answers.filter(
    (a) => a.type === 'matching' && a.isCorrect
  ).length;

  const headerRows = [
    ['LAPORAN NILAI INDIVIDUAL SISWA'],
    ['Nama Siswa', safeExcelCell(submission.studentName)],
    ['No. Peserta / NIS', safeExcelCell(submission.studentIdNumber || '-')],
    ['Nama Mata Pelajaran', safeExcelCell(exam.subject)],
    ['Judul Ujian / Asesmen', safeExcelCell(exam.title)],
    ['Guru Pengampu', safeExcelCell(exam.teacherName || '-')],
    ['Kelas', safeExcelCell(submission.className || `Kelas ${exam.gradeLevel} (${exam.className})`)],
    ['Pilihan Ganda Benar', `${mcCorrect}/${mcTotal} (${submission.mcScore}/${submission.mcMaxScore} poin)`],
    ['Menjodohkan Benar', `${matchCorrect}/${matchTotal} (${submission.matchingScore}/${submission.matchingMaxScore} poin)`],
    ['Skor Essay', `${submission.essayScore}/${submission.essayMaxScore} poin`],
    ['Total Poin', `${submission.totalScore}/${submission.maxTotalScore}`],
    ['Nilai Akhir (%)', submission.percentage],
    ['Status KKM', submission.passed ? 'TUNTAS' : 'BELUM TUNTAS'],
    ['Ringkasan Analisis AI', safeExcelCell(submission.aiSummary)],
    [],
    [
      'No. Soal',
      'Bagian Soal',
      'Jawaban Siswa',
      'Kunci Jawaban',
      'Skor Awal AI',
      'Skor Akhir',
      'Bobot Maks',
      'Status',
      'Diedit Manual',
      'Catatan Koreksi',
    ],
  ];

  const answerRows = submission.answers.map((ans) => {
    const tipeLabel =
      ans.type === 'multiple_choice'
        ? 'Pilihan Ganda'
        : ans.type === 'matching'
          ? 'Menjodohkan'
          : 'Essay';
    return [
      ans.number,
      tipeLabel,
      safeExcelCell(ans.studentAnswer),
      safeExcelCell(ans.correctAnswer),
      ans.aiScore,
      ans.score,
      ans.maxScore,
      ans.isCorrect ? 'Benar' : 'Salah / Kurang',
      ans.isManuallyEdited ? 'Ya' : 'Tidak',
      safeExcelCell(
        ans.teacherNote
          ? `${ans.aiReason} | Catatan Guru: ${ans.teacherNote}`
          : ans.aiReason
      ),
    ];
  });

  const ws = XLSX.utils.aoa_to_sheet([...headerRows, ...answerRows]);
  ws['!cols'] = [
    { wch: 22 },
    { wch: 16 },
    { wch: 32 },
    { wch: 28 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 46 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Nilai Siswa');

  XLSX.writeFile(
    wb,
    `${sanitizeFilename(submission.studentName)}_${sanitizeFilename(exam.subject)}_Nilai_Individual.xlsx`
  );
}

export function exportExamResultsToPdf(
  exam: Exam,
  submissions: StudentSubmission[]
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(`Rekap Nilai Keseluruhan Siswa — ${exam.subject}`, 14, 16);

  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Ujian: ${exam.title}  |  Guru Pengampu: ${exam.teacherName || '-'}  |  Kelas ${exam.gradeLevel} (${exam.className})  |  KKM: ${exam.passingScore}%`,
    14,
    23
  );

  const avg =
    submissions.length > 0
      ? (
          submissions.reduce((acc, s) => acc + s.percentage, 0) /
          submissions.length
        ).toFixed(1)
      : '0.0';
  const passedCount = submissions.filter((s) => s.passed).length;

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Total Siswa: ${submissions.length}   |   Rata-rata Nilai Akhir: ${avg}%   |   Tuntas KKM: ${passedCount}/${submissions.length}   |   Dicetak: ${new Date().toLocaleDateString('id-ID')}`,
    14,
    29
  );

  autoTable(doc, {
    startY: 34,
    head: [
      [
        'No',
        'Nama Siswa',
        'Mata Pelajaran',
        'Kelas',
        'PG Benar',
        'Menjodohkan',
        'Skor Essay',
        'Total Poin',
        'Nilai Akhir',
        'Status',
      ],
    ],
    body: submissions.map((s, idx) => {
      const mcTotal = s.answers.filter(
        (a) => a.type === 'multiple_choice'
      ).length;
      const mcCorrect = s.answers.filter(
        (a) => a.type === 'multiple_choice' && a.isCorrect
      ).length;
      const matchTotal = s.answers.filter((a) => a.type === 'matching').length;
      const matchCorrect = s.answers.filter(
        (a) => a.type === 'matching' && a.isCorrect
      ).length;

      return [
        idx + 1,
        s.studentName,
        exam.subject,
        s.className || exam.className,
        `${mcCorrect}/${mcTotal} (${s.mcScore}p)`,
        `${matchCorrect}/${matchTotal} (${s.matchingScore}p)`,
        `${s.essayScore}/${s.essayMaxScore}`,
        `${s.totalScore}/${s.maxTotalScore}`,
        `${s.percentage}%`,
        s.passed ? 'TUNTAS' : 'REMEDIAL',
      ];
    }),
    styles: {
      fontSize: 8.5,
      cellPadding: 2.8,
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [2, 132, 199],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  doc.save(
    `${sanitizeFilename(exam.subject)}_${sanitizeFilename(exam.title)}_Rekap_Keseluruhan.pdf`
  );
}

export function exportSingleSubmissionToPdf(
  exam: Exam,
  submission: StudentSubmission
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('Laporan Nilai Individual Siswa', 14, 16);

  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Mata Pelajaran: ${exam.subject}  |  ${exam.title}  |  Guru: ${exam.teacherName || '-'}`,
    14,
    22
  );

  doc.setDrawColor(226, 232, 240);
  doc.line(14, 26, 196, 26);

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Nama Siswa: ${submission.studentName}`, 14, 33);
  doc.text(`Mata Pelajaran: ${exam.subject}`, 14, 39);
  doc.text(
    `Kelas: ${submission.className || `Kelas ${exam.gradeLevel} (${exam.className})`}`,
    110,
    33
  );
  doc.text(
    `Nilai Akhir: ${submission.percentage}% (${submission.totalScore}/${submission.maxTotalScore}) — ${submission.passed ? 'TUNTAS KKM' : 'BELUM TUNTAS'}`,
    110,
    39
  );

  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  const summaryLines = doc.splitTextToSize(
    `Ringkasan Analisis AI: ${submission.aiSummary}`,
    182
  );
  doc.text(summaryLines, 14, 47);

  const tableStartY = 51 + summaryLines.length * 4.2;

  autoTable(doc, {
    startY: tableStartY,
    head: [
      ['No', 'Bagian', 'Jawaban Siswa', 'Kunci', 'Skor', 'Catatan Koreksi'],
    ],
    body: submission.answers.map((a) => {
      const tipe =
        a.type === 'multiple_choice'
          ? 'PG'
          : a.type === 'matching'
            ? 'Jodoh'
            : 'Essay';
      const note = a.teacherNote
        ? `${a.aiReason} [Guru: ${a.teacherNote}]`
        : a.aiReason;
      return [
        a.number,
        tipe,
        a.studentAnswer,
        a.correctAnswer,
        `${a.score}/${a.maxScore}${a.isManuallyEdited ? ' (Edit)' : ''}`,
        note,
      ];
    }),
    styles: {
      fontSize: 8.2,
      cellPadding: 2.3,
      overflow: 'linebreak',
    },
    columnStyles: {
      0: { cellWidth: 10 },
      1: { cellWidth: 15 },
      2: { cellWidth: 40 },
      3: { cellWidth: 34 },
      4: { cellWidth: 22 },
      5: { cellWidth: 61 },
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
    },
  });

  doc.save(
    `${sanitizeFilename(submission.studentName)}_${sanitizeFilename(exam.subject)}_Nilai_Individual.pdf`
  );
}
