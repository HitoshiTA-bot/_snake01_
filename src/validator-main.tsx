// 單一 HTML 版（excel-validator.html）的進入點
import { createRoot } from 'react-dom/client';
import ValidatorApp from './ValidatorApp';

document.body.style.margin = '0';
createRoot(document.getElementById('root')!).render(<ValidatorApp />);
