import { NavLink, Route, Routes } from 'react-router-dom';
import { PeoplePage } from './pages/PeoplePage.js';
import { BusinessesPage } from './pages/BusinessesPage.js';
import { ProfilePage } from './pages/ProfilePage.js';
import { NewTaskPage } from './pages/NewTaskPage.js';
import { TasksPage } from './pages/TasksPage.js';
import { TaskDetailPage } from './pages/TaskDetailPage.js';
import { ExperimentsPage } from './pages/ExperimentsPage.js';

export function App(): JSX.Element {
  return (
    <div className="app">
      <aside className="sidebar">
        <h1>🎙️ Voice Agent</h1>
        <nav>
          <NavLink to="/" end>Tasks</NavLink>
          <NavLink to="/new">New task</NavLink>
          <NavLink to="/people">People</NavLink>
          <NavLink to="/businesses">Businesses</NavLink>
          <NavLink to="/experiments">Experiments</NavLink>
          <NavLink to="/profile">My profile</NavLink>
        </nav>
      </aside>
      <main className="content">
        <Routes>
          <Route path="/" element={<TasksPage />} />
          <Route path="/new" element={<NewTaskPage />} />
          <Route path="/tasks/:id" element={<TaskDetailPage />} />
          <Route path="/people" element={<PeoplePage />} />
          <Route path="/businesses" element={<BusinessesPage />} />
          <Route path="/experiments" element={<ExperimentsPage />} />
          <Route path="/profile" element={<ProfilePage />} />
        </Routes>
      </main>
    </div>
  );
}
