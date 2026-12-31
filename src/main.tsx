import {createRoot} from 'react-dom/client';
// DEMO integration: selects an isolated, lazy application before importing production providers.
import App from './demo/DemoEntry';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <App />,
);
