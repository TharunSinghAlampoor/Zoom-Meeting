import { useCallback, useEffect, useState } from 'react';
import {
  banAdminUser,
  deleteAdminMeeting,
  getAdminMeetings,
  getAdminStats,
  getAdminUsers,
  unbanAdminUser,
} from '../api/admin';
import { extractApiError } from '../api/errors';
import {
  ErrorAlert,
  LoadingSpinner,
  MeetingStatusBadge,
} from '../components/StatusAlerts';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../hooks/useAuth';

function formatDate(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function AdminDashboard() {
  const { user: currentAdmin } = useAuth();
  const toast = useToast();

  const [stats, setStats] = useState(null);
  const [loadingStats, setLoadingStats] = useState(true);
  const [statsError, setStatsError] = useState('');

  const [usersPage, setUsersPage] = useState({
    content: [],
    page: 0,
    totalPages: 0,
    totalElements: 0,
    last: true,
  });
  const [userPageIndex, setUserPageIndex] = useState(0);
  const [userSearchInput, setUserSearchInput] = useState('');
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [usersError, setUsersError] = useState('');
  const [busyUserId, setBusyUserId] = useState(null);

  const [meetingsPage, setMeetingsPage] = useState({
    content: [],
    page: 0,
    totalPages: 0,
    totalElements: 0,
    last: true,
  });
  const [meetingPageIndex, setMeetingPageIndex] = useState(0);
  const [meetingSearchInput, setMeetingSearchInput] = useState('');
  const [meetingSearchQuery, setMeetingSearchQuery] = useState('');
  const [meetingStatusFilter, setMeetingStatusFilter] = useState('');
  const [loadingMeetings, setLoadingMeetings] = useState(true);
  const [meetingsError, setMeetingsError] = useState('');
  const [busyMeetingId, setBusyMeetingId] = useState(null);

  const loadStats = useCallback(async () => {
    setLoadingStats(true);
    setStatsError('');
    try {
      const data = await getAdminStats();
      setStats(data);
    } catch (err) {
      setStatsError(extractApiError(err, 'Failed to load system statistics.'));
    } finally {
      setLoadingStats(false);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    setUsersError('');
    try {
      const data = await getAdminUsers({
        page: userPageIndex,
        size: 10,
        search: userSearchQuery,
      });
      setUsersPage(data);
    } catch (err) {
      setUsersError(extractApiError(err, 'Failed to load users list.'));
    } finally {
      setLoadingUsers(false);
    }
  }, [userPageIndex, userSearchQuery]);

  const loadMeetings = useCallback(async () => {
    setLoadingMeetings(true);
    setMeetingsError('');
    try {
      const data = await getAdminMeetings({
        page: meetingPageIndex,
        size: 10,
        status: meetingStatusFilter,
        search: meetingSearchQuery,
      });
      setMeetingsPage(data);
    } catch (err) {
      setMeetingsError(extractApiError(err, 'Failed to load meetings list.'));
    } finally {
      setLoadingMeetings(false);
    }
  }, [meetingPageIndex, meetingSearchQuery, meetingStatusFilter]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    loadMeetings();
  }, [loadMeetings]);

  const handleToggleBan = async (targetUser) => {
    setBusyUserId(targetUser.id);
    try {
      const updated = targetUser.isBanned
        ? await unbanAdminUser(targetUser.id)
        : await banAdminUser(targetUser.id);
      setUsersPage((prev) => ({
        ...prev,
        content: prev.content.map((item) => (item.id === updated.id ? updated : item)),
      }));
      toast.success(updated.isBanned ? `Banned ${updated.email}` : `Unbanned ${updated.email}`);
      loadStats();
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to update user status.'));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDeleteMeeting = async (meeting) => {
    setBusyMeetingId(meeting.id);
    try {
      await deleteAdminMeeting(meeting.id);
      toast.success(`Deleted meeting ${meeting.meetingCode}`);
      loadMeetings();
      loadUsers();
      loadStats();
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to delete meeting.'));
    } finally {
      setBusyMeetingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Admin Console</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--fg-secondary)' }}>
            Monitor platform usage, ban or restore users, and moderate meetings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            loadStats();
            loadUsers();
            loadMeetings();
          }}
          className="zm-btn-secondary self-start px-3.5 py-2 text-xs"
        >
          Refresh All
        </button>
      </div>

      {/* System Stats Cards */}
      <section aria-label="Platform statistics">
        {loadingStats && !stats ? (
          <div className="flex justify-center py-6">
            <LoadingSpinner label="Loading statistics..." />
          </div>
        ) : statsError ? (
          <ErrorAlert message={statsError} onRetry={loadStats} />
        ) : stats ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div
              className="rounded-2xl border p-5"
              style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border)' }}
            >
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--fg-secondary)' }}>
                Total Users
              </p>
              <p className="mt-2 text-3xl font-bold tabular-nums">{stats.totalUsers}</p>
              <p className="mt-1 text-xs" style={{ color: 'var(--fg-secondary)' }}>
                {stats.activeUsers} active &middot; {stats.bannedUsers} banned
              </p>
            </div>

            <div
              className="rounded-2xl border p-5"
              style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border)' }}
            >
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--fg-secondary)' }}>
                Total Meetings
              </p>
              <p className="mt-2 text-3xl font-bold tabular-nums">{stats.totalMeetings}</p>
              <p className="mt-1 text-xs" style={{ color: 'var(--fg-secondary)' }}>
                {stats.activeMeetings} active &middot; {stats.scheduledMeetings} scheduled
              </p>
            </div>

            <div
              className="rounded-2xl border p-5"
              style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border)' }}
            >
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--fg-secondary)' }}>
                Total Recordings
              </p>
              <p className="mt-2 text-3xl font-bold tabular-nums">{stats.totalRecordings}</p>
              <p className="mt-1 text-xs" style={{ color: 'var(--fg-secondary)' }}>
                {stats.endedMeetings} ended calls
              </p>
            </div>

            <div
              className="rounded-2xl border p-5"
              style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border)' }}
            >
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--fg-secondary)' }}>
                Total Participants
              </p>
              <p className="mt-2 text-3xl font-bold tabular-nums">{stats.totalParticipants}</p>
              <p className="mt-1 text-xs" style={{ color: 'var(--fg-secondary)' }}>
                Cumulative room joins
              </p>
            </div>
          </div>
        ) : null}
      </section>

      {/* Users Management Table */}
      <section
        aria-label="Users management"
        className="rounded-2xl border shadow-sm"
        style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border)' }}
      >
        <div
          className="flex flex-col justify-between gap-3 border-b px-5 py-4 sm:flex-row sm:items-center"
          style={{ borderColor: 'var(--border)' }}
        >
          <div>
            <h2 className="text-lg font-semibold">Users ({usersPage.totalElements})</h2>
            <p className="text-xs" style={{ color: 'var(--fg-secondary)' }}>
              Search accounts by name or email, inspect hosted meeting counts, and ban/unban users.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setUserPageIndex(0);
              setUserSearchQuery(userSearchInput);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="search"
              value={userSearchInput}
              onChange={(e) => setUserSearchInput(e.target.value)}
              placeholder="Search name or email..."
              aria-label="Search users by name or email"
              className="zm-input w-56 px-3 py-1.5 text-xs"
            />
            <button type="submit" className="zm-btn-primary px-3 py-1.5 text-xs">
              Search
            </button>
          </form>
        </div>

        <div className="p-5">
          {loadingUsers ? (
            <div className="flex justify-center py-8">
              <LoadingSpinner label="Loading users..." />
            </div>
          ) : usersError ? (
            <ErrorAlert message={usersError} onRetry={loadUsers} />
          ) : usersPage.content.length === 0 ? (
            <p className="py-8 text-center text-sm" style={{ color: 'var(--fg-secondary)' }}>
              No users matched your search.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b uppercase" style={{ borderColor: 'var(--border)', color: 'var(--fg-secondary)' }}>
                    <th className="py-2.5 pr-4">User</th>
                    <th className="py-2.5 pr-4">Role</th>
                    <th className="py-2.5 pr-4">Meetings</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Joined</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border)' }}>
                  {usersPage.content.map((u) => {
                    const isSelf = Number(u.id) === Number(currentAdmin?.id);
                    const busy = busyUserId === u.id;
                    return (
                      <tr key={u.id}>
                        <td className="py-3 pr-4">
                          <div className="font-semibold">{u.name}</div>
                          <div className="font-mono text-[11px]" style={{ color: 'var(--fg-secondary)' }}>
                            {u.email}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase"
                            style={
                              u.isAdmin
                                ? { backgroundColor: 'var(--accent-muted)', color: 'var(--accent)' }
                                : { backgroundColor: 'var(--bg-tertiary)', color: 'var(--fg-secondary)' }
                            }
                          >
                            {u.isAdmin ? 'Admin' : 'Member'}
                          </span>
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums">{u.meetingCount}</td>
                        <td className="py-3 pr-4">
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase"
                            style={
                              u.isBanned
                                ? { backgroundColor: 'rgba(235, 57, 65, 0.18)', color: 'var(--danger)' }
                                : { backgroundColor: 'rgba(40, 167, 69, 0.18)', color: '#6ee7b7' }
                            }
                          >
                            {u.isBanned ? 'Banned' : 'Active'}
                          </span>
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap" style={{ color: 'var(--fg-secondary)' }}>
                          {formatDate(u.createdAt)}
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            disabled={busy || isSelf}
                            onClick={() => handleToggleBan(u)}
                            aria-label={`${u.isBanned ? 'Unban' : 'Ban'} ${u.email}`}
                            className={u.isBanned ? 'zm-btn-secondary px-3 py-1 text-xs' : 'zm-btn-danger px-3 py-1 text-xs'}
                          >
                            {isSelf ? 'You' : busy ? 'Saving...' : u.isBanned ? 'Unban' : 'Ban'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {usersPage.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between border-t pt-3 text-xs" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                disabled={userPageIndex === 0}
                onClick={() => setUserPageIndex((p) => Math.max(0, p - 1))}
                className="zm-btn-secondary px-3 py-1 disabled:opacity-50"
              >
                Previous
              </button>
              <span style={{ color: 'var(--fg-secondary)' }}>
                Page {usersPage.page + 1} of {usersPage.totalPages}
              </span>
              <button
                type="button"
                disabled={usersPage.last}
                onClick={() => setUserPageIndex((p) => p + 1)}
                className="zm-btn-secondary px-3 py-1 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Meetings Management Table */}
      <section
        aria-label="Meetings management"
        className="rounded-2xl border shadow-sm"
        style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border)' }}
      >
        <div
          className="flex flex-col justify-between gap-3 border-b px-5 py-4 lg:flex-row lg:items-center"
          style={{ borderColor: 'var(--border)' }}
        >
          <div>
            <h2 className="text-lg font-semibold">Meetings ({meetingsPage.totalElements})</h2>
            <p className="text-xs" style={{ color: 'var(--fg-secondary)' }}>
              Filter by status, search by code or host, or delete meetings.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setMeetingPageIndex(0);
              setMeetingSearchQuery(meetingSearchInput);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <select
              value={meetingStatusFilter}
              onChange={(e) => {
                setMeetingStatusFilter(e.target.value);
                setMeetingPageIndex(0);
              }}
              aria-label="Filter meetings by status"
              className="zm-input px-2.5 py-1.5 text-xs"
            >
              <option value="">All Statuses</option>
              <option value="SCHEDULED">SCHEDULED</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="ENDED">ENDED</option>
            </select>
            <input
              type="search"
              value={meetingSearchInput}
              onChange={(e) => setMeetingSearchInput(e.target.value)}
              placeholder="Search code or host..."
              aria-label="Search meetings by code or host"
              className="zm-input w-52 px-3 py-1.5 text-xs"
            />
            <button type="submit" className="zm-btn-primary px-3 py-1.5 text-xs">
              Search
            </button>
          </form>
        </div>

        <div className="p-5">
          {loadingMeetings ? (
            <div className="flex justify-center py-8">
              <LoadingSpinner label="Loading meetings..." />
            </div>
          ) : meetingsError ? (
            <ErrorAlert message={meetingsError} onRetry={loadMeetings} />
          ) : meetingsPage.content.length === 0 ? (
            <p className="py-8 text-center text-sm" style={{ color: 'var(--fg-secondary)' }}>
              No meetings matched the current filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b uppercase" style={{ borderColor: 'var(--border)', color: 'var(--fg-secondary)' }}>
                    <th className="py-2.5 pr-4">Meeting</th>
                    <th className="py-2.5 pr-4">Host</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Participants</th>
                    <th className="py-2.5 pr-4">Created</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border)' }}>
                  {meetingsPage.content.map((m) => {
                    const busy = busyMeetingId === m.id;
                    return (
                      <tr key={m.id}>
                        <td className="py-3 pr-4">
                          <div className="font-semibold">{m.title}</div>
                          <div className="font-mono text-[11px]" style={{ color: 'var(--fg-secondary)' }}>
                            {m.meetingCode}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <div>{m.hostName}</div>
                          <div className="font-mono text-[11px]" style={{ color: 'var(--fg-secondary)' }}>
                            {m.hostEmail}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <MeetingStatusBadge status={m.status} />
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums">{m.participantCount}</td>
                        <td className="py-3 pr-4 whitespace-nowrap" style={{ color: 'var(--fg-secondary)' }}>
                          {formatDate(m.createdAt)}
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDeleteMeeting(m)}
                            aria-label={`Delete meeting ${m.meetingCode}`}
                            className="zm-btn-danger px-3 py-1 text-xs"
                          >
                            {busy ? 'Deleting...' : 'Delete'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {meetingsPage.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between border-t pt-3 text-xs" style={{ borderColor: 'var(--border)' }}>
              <button
                type="button"
                disabled={meetingPageIndex === 0}
                onClick={() => setMeetingPageIndex((p) => Math.max(0, p - 1))}
                className="zm-btn-secondary px-3 py-1 disabled:opacity-50"
              >
                Previous
              </button>
              <span style={{ color: 'var(--fg-secondary)' }}>
                Page {meetingsPage.page + 1} of {meetingsPage.totalPages}
              </span>
              <button
                type="button"
                disabled={meetingsPage.last}
                onClick={() => setMeetingPageIndex((p) => p + 1)}
                className="zm-btn-secondary px-3 py-1 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
