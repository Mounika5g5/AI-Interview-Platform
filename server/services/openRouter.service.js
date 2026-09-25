import axios from "axios"

export const askAi = async (messages, temperature = 0.8) => {
    try {
        if(!messages || !Array.isArray(messages) || messages.length === 0) {
            throw new Error("Messages array is empty.");
        }
        const response = await axios.post("https://openrouter.ai/api/v1/chat/completions",
            {
                
                model: "openai/gpt-4o-mini",
                //model: "mistralai/mistral-7b-instruct:free",
              // model: "google/gemma-3-27b-it:free",
                //model: "meta-llama/llama-3.3-70b-instruct:free",
                temperature: temperature,
                messages: messages

            },
            {
            headers: {
            Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
            'Content-Type': 'application/json',
        },});

        const content = response?.data?.choices?.[0]?.message?.content;

        if (!content || !content.trim()) {
      throw new Error("AI returned empty response.");
    }

    return content
    } catch (error) {
            console.error("OpenRouter Error:", error.response?.data || error.message);
    throw new Error("OpenRouter API Error");

    }
}