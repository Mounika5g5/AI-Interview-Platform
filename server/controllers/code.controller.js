import axios from 'axios';

const languageMap = {
    'javascript': { compiler: 'nodejs-20.17.0' },
    'python': { compiler: 'cpython-3.14.0' },
    'java': { compiler: 'openjdk-jdk-22+36' },
    'cpp': { compiler: 'gcc-13.2.0' },
    'c': { compiler: 'gcc-13.2.0-c' }
};

export const runCode = async (req, res) => {
    try {
        const { code, language, stdin } = req.body;
        
        if (!code || !language) {
            return res.status(400).json({ message: "Code and language are required" });
        }

        const wandboxLang = languageMap[language.toLowerCase()];
        if (!wandboxLang) {
             return res.status(400).json({ message: "Unsupported language" });
        }
        
        // Wandbox execution requires specific filename matching for Java, or removing public class
        let finalCode = code;
        if (language.toLowerCase() === 'java') {
            finalCode = code.replace(/public\s+class\s+/g, 'class ');
        }

        const response = await axios.post('https://wandbox.org/api/compile.json', {
            compiler: wandboxLang.compiler,
            code: finalCode,
            stdin: stdin || ''
        });
        
        const runResult = response.data;
        
        const isSuccess = runResult.status === "0";
        
        let finalOutput = "";
        
        if (!isSuccess) {
             if (runResult.compiler_error) {
                 finalOutput = "=== Compilation Error ===\\n" + runResult.compiler_error;
             } else if (runResult.program_error) {
                 finalOutput = "=== Runtime Error ===\\n" + runResult.program_error;
             } else {
                 finalOutput = "=== Execution Failed ===\\nStatus Code: " + runResult.status;
             }
        } else {
             if (runResult.compiler_error) {
                 finalOutput = "=== Compilation Warnings ===\\n" + runResult.compiler_error + "\\n\\n";
             }
             finalOutput += "=== Output ===\\n" + (runResult.program_message || "Executed successfully with no output.");
        }

        res.json({
            output: finalOutput,
            isError: !isSuccess
        });
    } catch (error) {
        console.error("Code Execution Error:", error?.response?.data || error.message);
        res.status(500).json({ message: "API Execution Pipeline Error: " + (error.message || "Unknown error") });
    }
}
