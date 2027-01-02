import { createRoot } from 'react-dom/client';
import SavedLifeHistory from '../src/components/SavedLifeHistory';

createRoot(document.getElementById('root')!).render(<SavedLifeHistory worldId={36} status="SAVED" />);
