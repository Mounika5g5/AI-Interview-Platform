import axios from 'axios';

async function test() {
  try {
    const py = await axios.post('http://localhost:10000/api/code/execute', {
      language: 'python',
      code: 'print("Hello Python")'
    });
    console.log('Python Output:', py.data);
    
    const cpp = await axios.post('http://localhost:10000/api/code/execute', {
      language: 'cpp',
      code: '#include <iostream>\nint main() { std::cout << "Hello C++" << std::endl; return 0; }'
    });
    console.log('C++ Output:', cpp.data);
  } catch (err) {
    console.log('Error:', err.response?.data || err.message);
  }
}
test();
