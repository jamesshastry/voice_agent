import { AppShell } from '@astryxdesign/core/AppShell';
import { Badge } from '@astryxdesign/core/Badge';
import { LinkProvider } from '@astryxdesign/core/Link';
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { type ComponentProps, type ForwardedRef, forwardRef } from 'react';
import { NavLink, Route, Routes, useLocation, Link as RouterLink } from 'react-router-dom';
import { PeoplePage } from './pages/PeoplePage.js';
import { BusinessesPage } from './pages/BusinessesPage.js';
import { ProfilePage } from './pages/ProfilePage.js';
import { NewTaskPage } from './pages/NewTaskPage.js';
import { TasksPage } from './pages/TasksPage.js';
import { TaskDetailPage } from './pages/TaskDetailPage.js';
import { ExperimentsPage } from './pages/ExperimentsPage.js';
import { LearnPage } from './pages/LearnPage.js';
import { LiveExperimentsPage } from './pages/LiveExperimentsPage.js';

const RouterAnchor = forwardRef(function RouterAnchor(
  { href, ...props }: ComponentProps<'a'>,
  ref: ForwardedRef<HTMLAnchorElement>,
) {
  return <RouterLink ref={ref} to={href ?? '/'} {...props} />;
});

export function App(): JSX.Element {
  const location = useLocation();
  return (
    <LinkProvider component={RouterAnchor}>
      <AppShell
        height="auto"
        variant="section"
        contentPadding={6}
        sideNav={
          <SideNav
            header={
              <SideNavHeading
                heading="Voice Agent"
                superheading="Operator console"
                subheading="Tasks and experiments"
                headingHref="/"
                headerEndContent={<Badge variant="info" label="Local" />}
              />
            }
            collapsible
          >
            <SideNavSection title="Operate">
              <SideNavItem label="Tasks" href="/" isSelected={location.pathname === '/'} icon="checkDouble" />
              <SideNavItem label="New task" href="/new" isSelected={location.pathname === '/new'} icon="microphone" />
            </SideNavSection>
            <SideNavSection title="Experiment">
              <SideNavItem
                label="Experiments"
                href="/experiments"
                isSelected={location.pathname === '/experiments'}
                icon="arrowsUpDown"
              />
              <SideNavItem
                label="Live avatars"
                href="/experiments/live"
                isSelected={location.pathname === '/experiments/live'}
                icon="microphone"
              />
              <SideNavItem label="Learn" href="/experiments/learn" isSelected={location.pathname === '/experiments/learn'} icon="info" />
            </SideNavSection>
            <SideNavSection title="Directory">
              <SideNavItem label="People" href="/people" isSelected={location.pathname === '/people'} icon="search" />
              <SideNavItem
                label="Businesses"
                href="/businesses"
                isSelected={location.pathname === '/businesses'}
                icon="wrench"
              />
              <SideNavItem
                label="My profile"
                href="/profile"
                isSelected={location.pathname === '/profile'}
                icon="wrench"
              />
            </SideNavSection>
          </SideNav>
        }
      >
        <div className="page-frame">
        <Routes>
          <Route path="/" element={<TasksPage />} />
          <Route path="/new" element={<NewTaskPage />} />
          <Route path="/tasks/:id" element={<TaskDetailPage />} />
          <Route path="/people" element={<PeoplePage />} />
          <Route path="/businesses" element={<BusinessesPage />} />
          <Route path="/experiments" element={<ExperimentsPage />} />
          <Route path="/experiments/live" element={<LiveExperimentsPage />} />
          <Route path="/experiments/learn" element={<LearnPage />} />
          <Route path="/profile" element={<ProfilePage />} />
        </Routes>
        </div>
      </AppShell>
    </LinkProvider>
  );
}
