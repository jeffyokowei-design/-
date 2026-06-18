const sampleMatrix = `0.48,0.47,0.48,0.47,0.48
0.48,0.20,0.18,0.48,0.47
0.47,0.19,0.16,0.47,0.48
0.48,0.18,0.17,0.48,0.47
0.47,0.48,0.47,0.48,0.47`;

const sampleKernel = `-1,-1,-1
-1,8,-1
-1,-1,-1`;

const els = {
  matrixInput: document.getElementById("matrixInput"),
  kernelInput: document.getElementById("kernelInput"),
  csvInput: document.getElementById("csvInput"),
  excelInput: document.getElementById("excelInput"),
  matrixStatus: document.getElementById("matrixStatus"),
  kernelStatus: document.getElementById("kernelStatus"),
  resultMatrix: document.getElementById("resultMatrix"),
  heatmap: document.getElementById("heatmap"),
  stepSelect: document.getElementById("stepSelect"),
  stepDetail: document.getElementById("stepDetail"),
  eigenTarget: document.getElementById("eigenTarget"),
  eigenOutput: document.getElementById("eigenOutput"),
  powerOutput: document.getElementById("powerOutput"),
  ahpOutput: document.getElementById("ahpOutput"),
  animationMatrix: document.getElementById("animationMatrix"),
  frameLabel: document.getElementById("frameLabel"),
  frameValue: document.getElementById("frameValue"),
  toleranceInput: document.getElementById("toleranceInput"),
};

let state = {
  matrix: [],
  kernel: [],
  result: [],
  steps: [],
  frames: [],
  frameIndex: 0,
  timer: null,
};

function parseValue(value) {
  const text = String(value).trim();
  if (!text) return NaN;
  if (text.includes("/")) {
    const parts = text.split("/");
    if (parts.length === 2) return Number(parts[0]) / Number(parts[1]);
  }
  return Number(text);
}

function parseMatrix(text) {
  const rows = text.trim().split(/\r?\n/).filter(Boolean).map((line) =>
    line.split(/,|\t|\s+/).filter(Boolean).map(parseValue)
  );
  if (!rows.length) throw new Error("矩陣不可為空");
  const width = rows[0].length;
  if (!width || rows.some((row) => row.length !== width || row.some((v) => !Number.isFinite(v)))) {
    throw new Error("矩陣格式需為等寬數值表格");
  }
  return rows;
}

function formatNumber(value, digits = 4) {
  if (!Number.isFinite(value)) return String(value);
  const fixed = Number(value.toFixed(digits));
  return Object.is(fixed, -0) ? "0" : String(fixed);
}

function matrixToText(matrix) {
  return matrix.map((row) => row.map((v) => formatNumber(v)).join(", ")).join("\n");
}

function renderMatrix(target, matrix, activeCells = []) {
  if (!matrix.length) {
    target.className = "matrix-table empty";
    target.textContent = "尚未計算";
    return;
  }
  const active = new Set(activeCells.map(([r, c]) => `${r},${c}`));
  target.className = target.classList.contains("compact") ? "matrix-table compact" : "matrix-table";
  target.innerHTML = "";
  target.style.gridTemplateColumns = `repeat(${matrix[0].length}, minmax(48px, max-content))`;
  matrix.forEach((row, r) => {
    row.forEach((value, c) => {
      const cell = document.createElement("div");
      cell.className = `matrix-cell${active.has(`${r},${c}`) ? " active" : ""}`;
      cell.textContent = formatNumber(value);
      target.appendChild(cell);
    });
  });
}

function getMode() {
  return document.querySelector("input[name='convMode']:checked").value;
}

function convolve(input, kernel, mode) {
  const useCorrelation = mode === "correlation";
  const k = useCorrelation ? kernel : kernel.slice().reverse().map((row) => row.slice().reverse());
  const rows = input.length;
  const cols = input[0].length;
  const kr = k.length;
  const kc = k[0].length;
  const padR = mode === "full" ? kr - 1 : mode === "same" || mode === "correlation" ? Math.floor(kr / 2) : 0;
  const padC = mode === "full" ? kc - 1 : mode === "same" || mode === "correlation" ? Math.floor(kc / 2) : 0;
  const outRows = mode === "valid" ? rows - kr + 1 : rows + padR * 2 - kr + 1;
  const outCols = mode === "valid" ? cols - kc + 1 : cols + padC * 2 - kc + 1;
  if (outRows <= 0 || outCols <= 0) throw new Error("Valid 模式下卷積核不可大於原始矩陣");

  const result = [];
  const steps = [];
  const frames = [];
  for (let r = 0; r < outRows; r += 1) {
    const row = [];
    for (let c = 0; c < outCols; c += 1) {
      let sum = 0;
      const terms = [];
      const activeCells = [];
      for (let i = 0; i < kr; i += 1) {
        for (let j = 0; j < kc; j += 1) {
          const srcR = r + i - padR;
          const srcC = c + j - padC;
          const x = srcR >= 0 && srcR < rows && srcC >= 0 && srcC < cols ? input[srcR][srcC] : 0;
          const kval = k[i][j];
          sum += kval * x;
          terms.push({ kval, x, srcR, srcC });
          if (srcR >= 0 && srcR < rows && srcC >= 0 && srcC < cols) activeCells.push([srcR, srcC]);
        }
      }
      row.push(sum);
      const label = `位置(${r + 1},${c + 1})`;
      steps.push({
        label,
        detail: `${label}\n\n${terms.map((t, index) => `${index ? "+" : ""}(${formatNumber(t.kval)}x${formatNumber(t.x)})`).join("\n")}\n\n=${formatNumber(sum)}`,
      });
      frames.push({ label, value: sum, activeCells });
    }
    result.push(row);
  }
  return { result, steps, frames };
}

function plotHeatmap(matrix) {
  if (!matrix.length) return;
  Plotly.newPlot(els.heatmap, [{
    z: matrix,
    type: "heatmap",
    colorscale: "Viridis",
    hovertemplate: "row %{y}, col %{x}<br>value %{z:.4f}<extra></extra>",
  }], {
    margin: { t: 20, r: 20, b: 45, l: 45 },
    xaxis: { title: "Column" },
    yaxis: { title: "Row", autorange: "reversed" },
  }, { responsive: true, displaylogo: false });
}

function getSquareMatrix(target) {
  const matrix = target === "convolution" ? state.result : state.matrix;
  if (!matrix.length || matrix.length !== matrix[0].length) return null;
  return matrix;
}

function toArray(value) {
  const array = value?.toArray ? value.toArray() : value;
  if (!Array.isArray(array)) return [array];
  return Array.isArray(array[0]) && array[0].length === 1 ? array.map((row) => row[0]) : array;
}

function eigenAnalysis(matrix) {
  const eig = math.eigs(math.matrix(matrix));
  const values = toArray(eig.values);
  const magnitudes = values.map((v) => Math.abs(math.re(v)));
  const maxIndex = magnitudes.indexOf(Math.max(...magnitudes));
  let vector = [];
  if (Array.isArray(eig.eigenvectors)) {
    vector = toArray(eig.eigenvectors[maxIndex].vector);
  } else if (eig.vectors) {
    const vectors = toArray(eig.vectors);
    vector = vectors.map((row) => row[maxIndex]);
  }
  return { values, maxValue: values[maxIndex], vector };
}

function runPowerMethod(matrix) {
  const n = matrix.length;
  const tolerance = Number(els.toleranceInput.value) || 0.0001;
  let x = Array(n).fill(1);
  let lambda = 0;
  const lines = [`初始向量 x0 = [${x.join(", ")}]`];
  for (let iter = 1; iter <= 50; iter += 1) {
    const y = matrix.map((row) => row.reduce((sum, value, i) => sum + value * x[i], 0));
    const norm = Math.max(...y.map(Math.abs)) || 1;
    const nextX = y.map((v) => v / norm);
    const nextLambda = y.reduce((sum, value, i) => sum + value * nextX[i], 0) /
      nextX.reduce((sum, value) => sum + value * value, 0);
    lines.push(`\n第 ${iter} 輪`);
    lines.push(`x${iter} = A x${iter - 1} = [${y.map((v) => formatNumber(v)).join(", ")}]`);
    lines.push(`正規化 x${iter} = [${nextX.map((v) => formatNumber(v)).join(", ")}]`);
    lines.push(`λ ≈ ${formatNumber(nextLambda, 6)}`);
    if (Math.abs(nextLambda - lambda) < tolerance && iter > 1) {
      return { lambda: nextLambda, vector: nextX, detail: `${lines.join("\n")}\n\n已收斂：λmax ≈ ${formatNumber(nextLambda, 6)}` };
    }
    x = nextX;
    lambda = nextLambda;
  }
  return { lambda, vector: x, detail: `${lines.join("\n")}\n\n達到 50 輪停止：λmax ≈ ${formatNumber(lambda, 6)}` };
}

function updateEigen() {
  const matrix = getSquareMatrix(els.eigenTarget.value);
  if (!matrix) {
    els.eigenOutput.textContent = "目標矩陣不是方陣，無法計算 det(A-lambda I)=0 與特徵值。";
    els.powerOutput.textContent = "Power Method 需要方陣。";
    return;
  }
  try {
    const power = runPowerMethod(matrix);
    const analysis = eigenAnalysis(matrix);
    els.eigenOutput.textContent = [
      "det(A-lambda I)=0",
      "",
      ...analysis.values.map((value, i) => `lambda${i + 1} = ${formatNumber(math.re(value), 6)}`),
      "",
      `最大特徵值 lambda max = ${formatNumber(math.re(analysis.maxValue), 6)}`,
      `對應特徵向量 v = [${analysis.vector.map((v) => formatNumber(math.re(v), 6)).join(", ")}]`,
    ].join("\n");
    els.powerOutput.textContent = power.detail;
  } catch (error) {
    els.eigenOutput.textContent = `特徵值計算失敗：${error.message}`;
    try {
      els.powerOutput.textContent = runPowerMethod(matrix).detail;
    } catch (powerError) {
      els.powerOutput.textContent = `Power Method 計算失敗：${powerError.message}`;
    }
  }
}

function runAhp() {
  try {
    const matrix = parseMatrix(els.matrixInput.value);
    if (matrix.length !== matrix[0].length) throw new Error("AHP 需要方陣");
    const power = runPowerMethod(matrix);
    const n = matrix.length;
    const riTable = { 1: 0, 2: 0, 3: 0.58, 4: 0.9, 5: 1.12, 6: 1.24, 7: 1.32, 8: 1.41, 9: 1.45, 10: 1.49 };
    const ci = (power.lambda - n) / (n - 1);
    const ri = riTable[n] ?? 1.49;
    const cr = ri === 0 ? 0 : ci / ri;
    els.ahpOutput.textContent = [
      `lambda max = ${formatNumber(power.lambda, 6)}`,
      `CI = (lambda max - n) / (n - 1) = ${formatNumber(ci, 6)}`,
      `RI = ${ri}`,
      `CR = CI / RI = ${formatNumber(cr, 6)}`,
      "",
      cr < 0.1 ? "CR < 0.1\n一致性通過" : "CR > 0.1\n一致性不通過",
    ].join("\n");
  } catch (error) {
    els.ahpOutput.textContent = `AHP 計算失敗：${error.message}`;
  }
}

function updateSteps() {
  els.stepSelect.innerHTML = "";
  state.steps.forEach((step, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = step.label;
    els.stepSelect.appendChild(option);
  });
  els.stepDetail.textContent = state.steps[0]?.detail || "所有位置皆可在計算後展開。";
}

function showFrame(index) {
  if (!state.frames.length) return;
  state.frameIndex = (index + state.frames.length) % state.frames.length;
  const frame = state.frames[state.frameIndex];
  renderMatrix(els.animationMatrix, state.matrix, frame.activeCells);
  els.frameLabel.textContent = `Frame ${state.frameIndex + 1} / ${state.frames.length}`;
  els.frameValue.textContent = `${frame.label} = ${formatNumber(frame.value)}`;
}

function runAll() {
  try {
    state.matrix = parseMatrix(els.matrixInput.value);
    state.kernel = parseMatrix(els.kernelInput.value);
    const { result, steps, frames } = convolve(state.matrix, state.kernel, getMode());
    state.result = result;
    state.steps = steps;
    state.frames = frames;
    els.matrixStatus.textContent = `${state.matrix.length} x ${state.matrix[0].length}`;
    els.kernelStatus.textContent = `${state.kernel.length} x ${state.kernel[0].length}`;
    renderMatrix(els.resultMatrix, result);
    plotHeatmap(result);
    updateSteps();
    showFrame(0);
    updateEigen();
  } catch (error) {
    alert(error.message);
  }
}

function loadSample() {
  els.matrixInput.value = sampleMatrix;
  els.kernelInput.value = sampleKernel;
  runAll();
}

function readCsv(file) {
  const reader = new FileReader();
  reader.onload = () => {
    els.matrixInput.value = reader.result;
    runAll();
  };
  reader.readAsText(file);
}

function readExcel(file) {
  const reader = new FileReader();
  reader.onload = (event) => {
    const workbook = XLSX.read(new Uint8Array(event.target.result), { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false });
    els.matrixInput.value = rows.filter((row) => row.length).map((row) => row.join(",")).join("\n");
    runAll();
  };
  reader.readAsArrayBuffer(file);
}

async function exportPng() {
  const canvas = await html2canvas(document.getElementById("resultCapture"), { backgroundColor: "#ffffff" });
  const link = document.createElement("a");
  link.download = "convolution-result.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}

async function exportPdf() {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF("p", "mm", "a4");
  const canvas = await html2canvas(document.getElementById("resultCapture"), { backgroundColor: "#ffffff" });
  const img = canvas.toDataURL("image/png");
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 12;
  let y = 14;

  function addWrappedText(text, size = 9) {
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(text, 184);
    lines.forEach((line) => {
      if (y > pageHeight - 14) {
        pdf.addPage();
        y = margin;
      }
      pdf.text(line, margin, y);
      y += size * 0.42;
    });
  }

  pdf.setFontSize(14);
  pdf.text("Convolution & Eigenvalue Analysis Platform", margin, y);
  y += 10;
  const report = [
    "Original Matrix:",
    matrixToText(state.matrix),
    "",
    "Kernel:",
    matrixToText(state.kernel),
    "",
    "Convolution Result:",
    matrixToText(state.result),
    "",
    "Eigenvalue Analysis:",
    els.eigenOutput.textContent,
    "",
    "Power Method:",
    els.powerOutput.textContent,
    "",
    "Convolution Steps:",
    state.steps.map((s) => s.detail).join("\n\n"),
  ].join("\n");
  addWrappedText(report);
  pdf.addPage();
  pdf.addImage(img, "PNG", 10, 12, 190, Math.min(260, (canvas.height * 190) / canvas.width));
  pdf.save("convolution-analysis-report.pdf");
}

document.getElementById("loadSampleBtn").addEventListener("click", loadSample);
document.getElementById("runAllBtn").addEventListener("click", runAll);
document.getElementById("runAhpBtn").addEventListener("click", runAhp);
document.getElementById("exportPngBtn").addEventListener("click", exportPng);
document.getElementById("exportPdfBtn").addEventListener("click", exportPdf);
document.getElementById("prevFrameBtn").addEventListener("click", () => showFrame(state.frameIndex - 1));
document.getElementById("nextFrameBtn").addEventListener("click", () => showFrame(state.frameIndex + 1));
document.getElementById("playBtn").addEventListener("click", (event) => {
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
    event.target.textContent = "播放";
  } else {
    state.timer = setInterval(() => showFrame(state.frameIndex + 1), 700);
    event.target.textContent = "暫停";
  }
});
els.stepSelect.addEventListener("change", () => {
  els.stepDetail.textContent = state.steps[Number(els.stepSelect.value)]?.detail || "";
});
els.eigenTarget.addEventListener("change", updateEigen);
els.toleranceInput.addEventListener("change", updateEigen);
els.csvInput.addEventListener("change", (event) => event.target.files[0] && readCsv(event.target.files[0]));
els.excelInput.addEventListener("change", (event) => event.target.files[0] && readExcel(event.target.files[0]));

loadSample();
