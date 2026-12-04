import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';

// 預設開啟 Excel 格式驗證器；網址加上 #snake 可開原本的貪食蛇遊戲。
const root = createRoot(document.getElementById('root')!);

if (location.hash === '#snake') {
  void import('./snake-entry.tsx').then(({default: App}) =>
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  );
} else {
  void import('./ValidatorApp.tsx').then(({default: ValidatorApp}) =>
    root.render(
      <StrictMode>
        <ValidatorApp />
      </StrictMode>,
    ),
  );
}
