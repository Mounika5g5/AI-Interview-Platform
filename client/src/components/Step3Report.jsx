import React from 'react'
import { FaArrowLeft } from 'react-icons/fa';
import { useNavigate } from 'react-router-dom';
import { motion } from "motion/react"
import { buildStyles, CircularProgressbar } from 'react-circular-progressbar';
import 'react-circular-progressbar/dist/styles.css';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import jsPDF from "jspdf"
import autoTable from "jspdf-autotable"

function Step3Report({ report }) {
  if (!report) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-gray-500 text-lg">Loading Report...</p>
      </div>
    );
  }
  const navigate = useNavigate()
  const {
    finalScore = 0,
    assertiveness,
    confidence = 0,
    communication = 0,
    correctness = 0,
    weakTopics = [],
    practiceNext = [],
    questionWiseScore = [],
  } = report;

  const assertivenessScore = assertiveness ?? confidence ?? 0;

  const questionScoreData = questionWiseScore.map((score, index) => ({
    name: `Q${index + 1}`,
    score: score.score || 0
  }))

  const skills = [
    { label: "Assertiveness", value: assertivenessScore },
    { label: "Communication", value: communication },
    { label: "Correctness", value: correctness },
  ];

  let performanceText = "";
  let shortTagline = "";

  if (finalScore >= 8) {
    performanceText = "Ready for job opportunities.";
    shortTagline = "Excellent clarity and structured responses.";
  } else if (finalScore >= 5) {
    performanceText = "Needs minor improvement before interviews.";
    shortTagline = "Good foundation, refine articulation.";
  } else {
    performanceText = "Significant improvement required.";
    shortTagline = "Work on clarity and assertiveness.";
  }

  const score = finalScore;
  const percentage = (score / 10) * 100;

  const downloadPDF = () => {
    const doc = new jsPDF("p", "mm", "a4");

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 20;
    const contentWidth = pageWidth - margin * 2;

    const ensureSpace = (neededHeight) => {
      if (currentY + neededHeight > pageHeight - margin) {
        doc.addPage();
        currentY = 20;
      }
    };

    let currentY = 25;

    // ================= TITLE =================
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.setTextColor(34, 197, 94);
    doc.text("AI Interview Performance Report", pageWidth / 2, currentY, {
      align: "center",
    });

    currentY += 5;

    doc.setDrawColor(34, 197, 94);
    doc.line(margin, currentY + 2, pageWidth - margin, currentY + 2);

    currentY += 15;

    // ================= FINAL SCORE BOX =================
    doc.setFillColor(240, 253, 244);
    doc.roundedRect(margin, currentY, contentWidth, 20, 4, 4, "F");

    doc.setFontSize(14);
    doc.setTextColor(0, 0, 0);
    doc.text(
      `Final Score: ${finalScore}/10`,
      pageWidth / 2,
      currentY + 12,
      { align: "center" }
    );

    currentY += 30;

    // ================= SKILLS BOX =================
    doc.setFillColor(249, 250, 251);
    doc.roundedRect(margin, currentY, contentWidth, 30, 4, 4, "F");

    doc.setFontSize(12);

    doc.text(`Assertiveness: ${assertivenessScore}`, margin + 10, currentY + 10);
    doc.text(`Communication: ${communication}`, margin + 10, currentY + 18);
    doc.text(`Correctness: ${correctness}`, margin + 10, currentY + 26);

    currentY += 40;

    // ================= ADVICE =================
    let advice = "";

    if (finalScore >= 8) {
      advice =
        "Excellent performance. Maintain assertiveness and structure. Continue refining clarity and supporting answers with strong real-world examples.";
    } else if (finalScore >= 5) {
      advice =
        "Good foundation shown. Improve clarity and structure. Practice delivering concise, assertive answers with stronger supporting examples.";
    } else {
      advice =
        "Significant improvement required. Focus on structured thinking, clarity, and assertive delivery. Practice answering aloud regularly.";
    }

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(220);
    doc.roundedRect(margin, currentY, contentWidth, 32, 4, 4);

    doc.setFont("helvetica", "bold");
    doc.text("Professional Advice", margin + 10, currentY + 10);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);

    const splitAdvice = doc.splitTextToSize(advice, contentWidth - 20);
    doc.text(splitAdvice, margin + 10, currentY + 19);

    currentY += 42;

    // ================= WEAK TOPICS & WHAT TO PRACTISE NEXT =================
    const weakText =
      weakTopics.length > 0
        ? weakTopics.join(", ")
        : "No major weak topics detected.";
    const weakLines = doc.splitTextToSize(weakText, contentWidth - 16);

    const practiceItems =
      practiceNext.length > 0
        ? practiceNext.map((item) => `• ${item}`)
        : ["• Continue practicing harder scenario and system-design follow-ups."];
    const practiceLines = practiceItems.flatMap((line) =>
      doc.splitTextToSize(line, contentWidth - 16)
    );

    const insightsHeight = 22 + weakLines.length * 5 + practiceLines.length * 5;
    ensureSpace(insightsHeight + 10);

    doc.setFillColor(254, 249, 195);
    doc.setDrawColor(234, 179, 8);
    doc.roundedRect(margin, currentY, contentWidth, insightsHeight, 4, 4, "FD");

    doc.setTextColor(0, 0, 0);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("Weak Topics", margin + 8, currentY + 9);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.text(weakLines, margin + 8, currentY + 15);

    const practiceStartY = currentY + 15 + weakLines.length * 5 + 3;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("What to Practise Next", margin + 8, practiceStartY);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.text(practiceLines, margin + 8, practiceStartY + 6);

    currentY += insightsHeight + 12;

    ensureSpace(40);

    // ================= QUESTION TABLE =================
    autoTable(doc, {
      startY: currentY,
      margin: { left: margin, right: margin },
      head: [["#", "Question", "Score", "Feedback, Gaps & Sample Answer"]],
      body: questionWiseScore.map((q, i) => {
        const parts = [];
        const fb = q.shortFeedback || q.feedback || "No feedback available.";
        parts.push(`Feedback: ${fb}`);
        if (Array.isArray(q.strengths) && q.strengths.length > 0) {
          parts.push(`Strengths: ${q.strengths.join("; ")}`);
        }
        if (Array.isArray(q.missingPoints) && q.missingPoints.length > 0) {
          parts.push(`Missing Points: ${q.missingPoints.join("; ")}`);
        }
        if (q.sampleAnswer) {
          parts.push(`Sample Answer: ${q.sampleAnswer}`);
        }
        return [
          `${i + 1}`,
          q.question || "Question not available",
          `${q.score ?? 0}/10`,
          parts.join("\n\n"),
        ];
      }),
      styles: {
        fontSize: 8.5,
        cellPadding: 4,
        valign: "top",
      },
      headStyles: {
        fillColor: [34, 197, 94],
        textColor: 255,
        halign: "center",
      },
      columnStyles: {
        0: { cellWidth: 9, halign: "center" },
        1: { cellWidth: 46 },
        2: { cellWidth: 16, halign: "center" },
        3: { cellWidth: "auto" },
      },
      alternateRowStyles: {
        fillColor: [249, 250, 251],
      },
    });

    doc.save("AI_Interview_Report.pdf");
  };

  return (
    <div className='min-h-screen bg-linear-to-br from-gray-50 to-green-50 px-4 sm:px-6 lg:px-10 py-8'>
      <div className='mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4'>
        <div className='md:mb-10 w-full flex items-start gap-4 flex-wrap'>
          <button
            onClick={() => navigate("/history")}
            className='mt-1 p-3 rounded-full bg-white shadow hover:shadow-md transition'><FaArrowLeft className='text-gray-600' /></button>

          <div>
            <h1 className='text-3xl font-bold flex-nowrap text-gray-800'>
              Interview Analytics Dashboard
            </h1>
            <p className='text-gray-500 mt-2'>
              AI-powered performance insights
            </p>

          </div>
        </div>

        <button onClick={downloadPDF} className='bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 rounded-xl shadow-md transition-all duration-300 font-semibold text-sm sm:text-base text-nowrap'>Download PDF</button>
      </div>


      <div className='grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8'>

        <div className='space-y-6'>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="bg-white rounded-2xl sm:rounded-3xl shadow-lg p-6 sm:p-8 text-center">

            <h3 className="text-gray-500 mb-4 sm:mb-6 text-sm sm:text-base">
              Overall Performance
            </h3>
            <div className='relative w-20 h-20 sm:w-25 sm:h-25 mx-auto'>
              <CircularProgressbar
                value={percentage}
                text={`${score}/10`}
                styles={buildStyles({
                  textSize: "18px",
                  pathColor: "#10b981",
                  textColor: "#ef4444",
                  trailColor: "#e5e7eb",
                })}
              />
            </div>

            <p className="text-gray-400 mt-3 text-xs sm:text-sm">
              Out of 10
            </p>

            <div className="mt-4">
              <p className="font-semibold text-gray-800 text-sm sm:text-base">
                {performanceText}
              </p>
              <p className="text-gray-500 text-xs sm:text-sm mt-1">
                {shortTagline}
              </p>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className='bg-white rounded-2xl sm:rounded-3xl shadow-lg p-6 sm:p-8'>
            <h3 className="text-base sm:text-lg font-semibold text-gray-700 mb-6">
              Skill Evaluation
            </h3>

            <div className='space-y-5'>
              {
                skills.map((s, i) => (
                  <div key={i}>
                    <div className='flex justify-between mb-2 text-sm sm:text-base'>

                      <span>{s.label}</span>
                      <span className='font-semibold text-green-600'>{s.value}</span>
                    </div>

                    <div className='bg-gray-200 h-2 sm:h-3 rounded-full'>
                      <div className='bg-green-500 h-full rounded-full'
                        style={{ width: `${s.value * 10}%` }}

                      ></div>

                    </div>


                  </div>
                ))
              }
            </div>

          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className='bg-white rounded-2xl sm:rounded-3xl shadow-lg p-6 sm:p-8 space-y-5'>
            <div>
              <h3 className="text-base sm:text-lg font-semibold text-gray-700 mb-3">
                Weak Topics
              </h3>
              {weakTopics.length > 0 ? (
                <div className='flex flex-wrap gap-2'>
                  {weakTopics.map((topic, idx) => (
                    <span
                      key={idx}
                      className='bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1 rounded-full text-xs sm:text-sm font-medium'
                    >
                      {topic}
                    </span>
                  ))}
                </div>
              ) : (
                <p className='text-sm text-gray-500'>
                  No major weak topics detected across your answers.
                </p>
              )}
            </div>

            <div>
              <h3 className="text-base sm:text-lg font-semibold text-gray-700 mb-3">
                What to Practise Next
              </h3>
              {practiceNext.length > 0 ? (
                <ul className='list-disc list-inside space-y-2 text-sm text-gray-700'>
                  {practiceNext.map((item, idx) => (
                    <li key={idx} className='leading-relaxed'>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className='text-sm text-gray-500'>
                  Keep practicing advanced scenario and trade-off questions.
                </p>
              )}
            </div>
          </motion.div>

        </div>

        <div className='lg:col-span-2 space-y-6'>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className='bg-white rounded-2xl sm:rounded-3xl shadow-lg p-5 sm:p-8'>
            <h3 className="text-base sm:text-lg font-semibold text-gray-700 mb-4 sm:mb-6">
              Performance Trend
            </h3>

            <div className='h-64 sm:h-72'>

              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={questionScoreData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" />
                  <YAxis domain={[0, 10]} />
                  <Tooltip />
                  <Area type="monotone"
                    dataKey="score"
                    stroke="#22c55e"
                    fill="#bbf7d0"
                    strokeWidth={3} />


                </AreaChart>

              </ResponsiveContainer>


            </div>


          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className='bg-white rounded-2xl sm:rounded-3xl shadow-lg p-5 sm:p-8'>
            <h3 className="text-base sm:text-lg font-semibold text-gray-700 mb-6">
              Question Breakdown
            </h3>
            <div className='space-y-6'>
              {questionWiseScore.map((q, i) => {
                const qAssertiveness = q.assertiveness ?? q.confidence ?? 0;
                const qFeedback = q.shortFeedback || q.feedback || "";
                return (
                  <div key={i} className='bg-gray-50 p-4 sm:p-6 rounded-xl sm:rounded-2xl border border-gray-200'>

                    <div className='flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3 mb-4'>
                      <div>
                        <p className="text-xs text-gray-400">
                          Question {i + 1}{q.topic ? ` • ${q.topic}` : ""}
                        </p>

                        <p className="font-semibold text-gray-800 text-sm sm:text-base leading-relaxed">
                          {q.question || "Question not available"}
                        </p>

                        {q.whyThisQuestion && (
                          <p className="text-xs text-emerald-700 mt-1">
                            <span className="font-semibold">Why this question:</span> {q.whyThisQuestion}
                          </p>
                        )}
                      </div>

                      <div className='bg-green-100 text-green-600 px-3 py-1 rounded-full font-bold text-xs sm:text-sm w-fit shrink-0'>
                        {q.score ?? 0}/10
                      </div>
                    </div>

                    <div className='flex flex-wrap gap-2 mb-4 text-xs'>
                      <span className='bg-white border border-gray-200 px-2.5 py-1 rounded-full text-gray-600'>
                        Correctness: <strong className='text-gray-800'>{q.correctness ?? 0}</strong>/10
                      </span>
                      <span className='bg-white border border-gray-200 px-2.5 py-1 rounded-full text-gray-600'>
                        Communication: <strong className='text-gray-800'>{q.communication ?? 0}</strong>/10
                      </span>
                      <span className='bg-white border border-gray-200 px-2.5 py-1 rounded-full text-gray-600'>
                        Assertiveness: <strong className='text-gray-800'>{qAssertiveness}</strong>/10
                      </span>
                    </div>

                    <div className='bg-white border border-gray-200 p-4 rounded-lg mb-4'>
                      <p className='text-xs text-gray-500 font-semibold mb-1'>
                        {q.type === 'coding' ? 'Your Code:' : 'Your Answer:'}
                      </p>
                      <pre className='text-sm text-gray-700 whitespace-pre-wrap font-mono overflow-x-auto'>
                        {q.answer || "No answer provided"}
                      </pre>
                      {q.type === 'coding' && q.codeSubmission?.testResults && (
                         <div className='mt-4 p-3 bg-gray-900 rounded border border-gray-700'>
                           <p className='text-xs text-green-400 font-semibold mb-1'>Execution Output:</p>
                           <pre className='text-xs text-green-300 whitespace-pre-wrap font-mono'>{q.codeSubmission.testResults}</pre>
                         </div>
                      )}
                    </div>

                    <div className='bg-green-50 border border-green-200 p-4 rounded-lg space-y-3'>
                      <div>
                        <p className='text-xs text-green-700 font-semibold mb-1'>
                          AI Feedback
                        </p>
                        <p className='text-sm text-gray-700 leading-relaxed'>
                          {qFeedback && qFeedback.trim() !== ""
                            ? qFeedback
                            : "No feedback available for this question."}
                        </p>
                      </div>

                      {Array.isArray(q.strengths) && q.strengths.length > 0 && (
                        <div>
                          <p className='text-xs text-emerald-700 font-semibold mb-1'>Strengths</p>
                          <ul className='list-disc list-inside text-sm text-gray-700 space-y-1'>
                            {q.strengths.map((s, idx) => (
                              <li key={idx}>{s}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {Array.isArray(q.missingPoints) && q.missingPoints.length > 0 && (
                        <div>
                          <p className='text-xs text-amber-700 font-semibold mb-1'>Missing Points</p>
                          <ul className='list-disc list-inside text-sm text-gray-700 space-y-1'>
                            {q.missingPoints.map((m, idx) => (
                              <li key={idx}>{m}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {q.sampleAnswer && (
                        <div className='pt-2 border-t border-green-200'>
                          <p className='text-xs text-gray-600 font-semibold mb-1'>Sample Answer</p>
                          <p className='text-sm text-gray-700 leading-relaxed'>{q.sampleAnswer}</p>
                        </div>
                      )}
                    </div>

                  </div>
                );
              })}
            </div>

          </motion.div>

        </div>
      </div>

    </div>
  )
}

export default Step3Report
