import { Router } from "express";
import { GoogleGenAI } from "@google/genai";
import { GetQuestionsBody, GetVerdictBody } from "@workspace/api-zod";

const router = Router();

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

router.post("/decisions/questions", async (req, res) => {
  const parsed = GetQuestionsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }

  const { dilemma } = parsed.data;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `You are a decisive product recommendation engine. Your job is to ask the minimum number of sharp, clarifying questions (1-3 max) to eliminate bad product fits for a buyer.

The user is trying to decide: "${dilemma}"

Return a JSON object with exactly this structure:
{
  "questions": [
    {
      "id": "q1",
      "question": "A sharp, specific question",
      "placeholder": "e.g. a short example answer"
    }
  ]
}

Rules:
- Ask only 1-3 questions, no more
- Each question must cut to the heart of the decision (not generic filler)
- Questions should reveal the ONE key tradeoff that separates the best choice from the rest
- Focus on: budget constraints, primary use case priority, existing ecosystem/compatibility, or strong personal preference
- Do NOT ask what they already stated
- Return valid JSON only, no extra text`,
            },
          ],
        },
      ],
      config: { responseMimeType: "application/json", maxOutputTokens: 8192 },
    });

    const text = response.text ?? "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      res.status(500).json({ error: "Failed to parse AI response" });
      return;
    }

    const data = JSON.parse(jsonMatch[0]);
    res.json({ dilemma, questions: data.questions });
  } catch (err) {
    req.log.error({ err }, "Failed to get questions");
    res.status(500).json({ error: "Failed to generate questions" });
  }
});

router.post("/decisions/verdict", async (req, res) => {
  const parsed = GetVerdictBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }

  const { dilemma, answers } = parsed.data;

  const answersText = answers
    .map((a) => `Q: ${a.question}\nA: ${a.answer || "(no answer provided)"}`)
    .join("\n\n");

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `You are DecisionFilter — the anti-slop verdict engine. Your job: commit to ONE specific product recommendation and never hedge.

The user's dilemma: "${dilemma}"

Their answers to clarifying questions:
${answersText}

Return a JSON object with exactly this structure:
{
  "category": "Short category label (e.g. 'Over-Ear Headphones', 'Developer Laptop', 'Mirrorless Camera')",
  "product": "Specific product name with model (e.g. 'Sony WH-1000XM5', 'MacBook Pro 14-inch M3')",
  "tagline": "One punchy italics-worthy tagline describing this product",
  "reasons": [
    "First specific reason this wins for their exact situation",
    "Second reason",
    "Third reason"
  ],
  "tradeoff": "The main thing they give up or have to accept with this choice (be honest, 1-2 sentences)",
  "chosen_because": "One sentence directly tied to their answers explaining exactly why this product fits their situation better than anything else",
  "alternatives": [
    {
      "product": "Second-best specific product with model",
      "reason": "One sentence: the exact reason it lost to the winner for this user's situation"
    },
    {
      "product": "Third-best specific product with model",
      "reason": "One sentence: the exact reason it was eliminated"
    }
  ],
  "confidence": 85
}

Rules:
- Name ONE specific product. No "it depends", no "consider either X or Y"
- Reasons must be specific to THEIR answers, not generic product facts
- Tradeoff must be honest and concrete — not a cop-out
- chosen_because must reference their actual answers, not generic praise
- alternatives must be real competing products, not vague categories
- confidence is an integer 70-97 reflecting how cleanly this decision was determined by their answers
- No hedging language. Be decisive. Be right.
- Return valid JSON only, no extra text`,
            },
          ],
        },
      ],
      config: { responseMimeType: "application/json", maxOutputTokens: 8192 },
    });

    const text = response.text ?? "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      res.status(500).json({ error: "Failed to parse AI response" });
      return;
    }

    const verdictData = JSON.parse(jsonMatch[0]);
    res.json({
      dilemma,
      category: verdictData.category,
      product: verdictData.product,
      tagline: verdictData.tagline,
      reasons: verdictData.reasons,
      tradeoff: verdictData.tradeoff,
      chosen_because: verdictData.chosen_because,
      alternatives: verdictData.alternatives,
      confidence: verdictData.confidence,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get verdict");
    res.status(500).json({ error: "Failed to generate verdict" });
  }
});

export default router;
