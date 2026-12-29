import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, GitBranch, MessageSquare, Plus, Search, Trash2, UserPlus, Users } from 'lucide-react';
import AppLayout from '../layouts/AppLayout';
import { useAuth } from '../context/AuthContext';
import {
  addGroupMember,
  ApiError,
  createGroup,
  createOrganisation,
  fetchGroupDetails,
  fetchGroupMembers,
  fetchMyGroups,
  fetchMyOrganisations,
  fetchOrganisationDetails,
  removeGroupMember,
  searchEmployees,
} from '../lib/api';
import type { EmployeeSearchResult, Group, GroupMember, Organisation } from '../types/api';

export default function WorkspacesPage() {
  const { activeGroupId, setActiveGroupId, reloadGroups } = useAuth();

  const [organisations, setOrganisations] = useState<Organisation[]>([]);
  const [selectedOrg, setSelectedOrg] = useState<Organisation | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create Organisation form
  const [orgName, setOrgName] = useState('');
  const [orgBio, setOrgBio] = useState('');
  const [orgLogo, setOrgLogo] = useState('');

  // Create Group form
  const [groupOrgId, setGroupOrgId] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupLogo, setGroupLogo] = useState('');

  // Add member form
  const [memberUsername, setMemberUsername] = useState('');
  const [memberRole, setMemberRole] = useState<'member' | 'admin'>('member');

  // Employee directory search
  const [empQuery, setEmpQuery] = useState('');
  const [empOrgFilter, setEmpOrgFilter] = useState('');
  const [empGroupFilter, setEmpGroupFilter] = useState('');
  const [empResults, setEmpResults] = useState<EmployeeSearchResult[]>([]);
  const [empLoading, setEmpLoading] = useState(false);
  const [empSearched, setEmpSearched] = useState(false);

  const loadWorkspaces = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [orgList, groupList] = await Promise.all([fetchMyOrganisations(), fetchMyGroups()]);
      setOrganisations(orgList);
      setGroups(groupList);

      if (orgList.length > 0) {
        setGroupOrgId((prev) => prev || orgList[0].id);
        setSelectedOrg((prev) => prev || orgList[0]);
      }

      if (groupList.length > 0) {
        const targetId =
          activeGroupId && groupList.some((g) => g.id === activeGroupId)
            ? activeGroupId
            : groupList[0].id;
        setActiveGroupId(targetId);
        const detail = await fetchGroupDetails(targetId);
        const mems = await fetchGroupMembers(targetId);
        setSelectedGroup(detail);
        setMembers(mems);
      } else {
        setSelectedGroup(null);
        setMembers([]);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load workspaces.');
    } finally {
      setLoading(false);
    }
  }, [activeGroupId, setActiveGroupId]);

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces]);

  const handleInspectOrg = async (orgId: string) => {
    setError('');
    try {
      const detail = await fetchOrganisationDetails(orgId);
      setSelectedOrg(detail);
      setGroupOrgId(detail.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load organisation details.');
    }
  };

  const handleInspectGroup = async (groupId: string) => {
    setError('');
    setActiveGroupId(groupId);
    try {
      const [detail, mems] = await Promise.all([
        fetchGroupDetails(groupId),
        fetchGroupMembers(groupId),
      ]);
      setSelectedGroup(detail);
      setMembers(mems);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load group details.');
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const created = await createOrganisation({
        org_name: orgName.trim(),
        ...(orgBio.trim() ? { bio: orgBio.trim() } : {}),
        ...(orgLogo.trim() ? { logo: orgLogo.trim() } : {}),
      });
      setOrgName('');
      setOrgBio('');
      setOrgLogo('');
      setGroupOrgId(created.id);
      setSelectedOrg(created);
      setNotice(`Organisation "${created.org_name}" created.`);
      await loadWorkspaces();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create organisation.');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupOrgId) {
      setError('Select or create an organisation first.');
      return;
    }
    setError('');
    setNotice('');
    try {
      const created = await createGroup({
        organisation: groupOrgId,
        group_name: groupName.trim(),
        ...(groupLogo.trim() ? { group_logo: groupLogo.trim() } : {}),
      });
      setGroupName('');
      setGroupLogo('');
      setActiveGroupId(created.id);
      setNotice(`Group "${created.group_name}" created.`);
      await reloadGroups();
      await loadWorkspaces();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create group.');
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) return;
    setError('');
    setNotice('');
    try {
      await addGroupMember(selectedGroup.id, memberUsername.trim(), memberRole);
      setNotice(`Added @${memberUsername.trim()} as ${memberRole}.`);
      setMemberUsername('');
      await handleInspectGroup(selectedGroup.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add member.');
    }
  };

  const handleRemoveMember = async (username: string) => {
    if (!selectedGroup) return;
    setError('');
    setNotice('');
    try {
      const res = await removeGroupMember(selectedGroup.id, username);
      setNotice(res.detail);
      await handleInspectGroup(selectedGroup.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove member.');
    }
  };

  const handleSearchEmployees = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError('');
    setEmpLoading(true);
    try {
      const res = await searchEmployees({
        q: empQuery.trim() || undefined,
        organisation_id: empOrgFilter || undefined,
        group_id: empGroupFilter || undefined,
        include_self: true,
        limit: 25,
      });
      setEmpResults(res.results);
      setEmpSearched(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to search employees.');
    } finally {
      setEmpLoading(false);
    }
  };

  const handleQuickAddEmployee = async (username: string) => {
    if (!selectedGroup) return;
    setError('');
    setNotice('');
    try {
      await addGroupMember(selectedGroup.id, username, 'member');
      setNotice(`Added @${username} to ${selectedGroup.group_name}.`);
      await handleInspectGroup(selectedGroup.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `Could not add @${username}.`);
    }
  };

  return (
    <AppLayout>
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Workspaces</h1>
            <p className="text-sm text-inkMuted">
              Manage organisations, groups, and team memberships.
            </p>
          </div>
          <button
            type="button"
            onClick={loadWorkspaces}
            className="px-3 py-1.5 rounded-md border border-hairline bg-surface hover:bg-mutedSurface text-xs font-medium"
          >
            Refresh
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-md border border-red-200 bg-red-50 text-red-700 text-xs animate-pop-in">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-md border border-teal-200 bg-teal-50 text-teal-800 text-xs animate-pop-in">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Organisations Panel */}
          <section className="lg:col-span-5 space-y-4">
            <div className="bg-surface border border-hairline rounded-lg p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-accent" />
                <h2 className="text-base font-semibold">Organisations</h2>
              </div>

              <form onSubmit={handleCreateOrg} className="space-y-3 pb-4 border-b border-hairline">
                <div className="text-xs font-medium text-inkMuted">Register New Organisation</div>
                <input
                  type="text"
                  required
                  placeholder="Organisation name (e.g. Acme Corp)"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className="w-full rounded-md border border-hairline bg-canvas px-3 py-1.5 text-sm focus:outline-none focus:border-accent"
                />
                <input
                  type="text"
                  placeholder="Bio (optional)"
                  value={orgBio}
                  onChange={(e) => setOrgBio(e.target.value)}
                  className="w-full rounded-md border border-hairline bg-canvas px-3 py-1.5 text-sm focus:outline-none focus:border-accent"
                />
                <input
                  type="url"
                  placeholder="Logo URL (optional)"
                  value={orgLogo}
                  onChange={(e) => setOrgLogo(e.target.value)}
                  className="w-full rounded-md border border-hairline bg-canvas px-3 py-1.5 text-sm focus:outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-accent hover:bg-accentHover text-white text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create Organisation
                </button>
              </form>

              <div className="space-y-2">
                {loading ? (
                  <div className="space-y-2 animate-pulse">
                    <div className="h-14 rounded-md bg-mutedSurface border border-hairline" />
                    <div className="h-14 rounded-md bg-mutedSurface border border-hairline" />
                  </div>
                ) : organisations.length === 0 ? (
                  <p className="text-xs text-inkMuted">No organisations yet.</p>
                ) : (
                  organisations.map((org) => {
                    const isSelected = selectedOrg?.id === org.id;
                    return (
                      <button
                        key={org.id}
                        type="button"
                        onClick={() => handleInspectOrg(org.id)}
                        className={`w-full text-left p-3 rounded-md border transition-all duration-200 ${
                          isSelected
                            ? 'border-accent bg-teal-50/40 shadow-sm'
                            : 'border-hairline bg-canvas hover:bg-mutedSurface/60 hover:-translate-y-0.5'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-sm">{org.org_name}</span>
                          <span className="text-[11px] font-mono text-inkMuted">
                            {org.groups_count ?? 0} groups
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-inkMuted mt-1 truncate">
                          {org.id}
                        </div>
                        {org.bio && (
                          <p className="text-xs text-inkMuted mt-1 line-clamp-2">{org.bio}</p>
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {selectedOrg && (
                <div className="p-3 rounded-md bg-mutedSurface border border-hairline text-xs space-y-1 animate-fade-in">
                  <div className="font-semibold">{selectedOrg.org_name}</div>
                  <div className="text-inkMuted">Owner: @{selectedOrg.owner_username}</div>
                  <div className="font-mono text-[11px] text-inkMuted break-all">{selectedOrg.id}</div>
                </div>
              )}
            </div>
          </section>

          {/* Right: Groups & Member Management */}
          <section className="lg:col-span-7 space-y-4">
            <div className="bg-surface border border-hairline rounded-lg p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-accent" />
                <h2 className="text-base font-semibold">Groups &amp; Members</h2>
              </div>

              <form onSubmit={handleCreateGroup} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pb-4 border-b border-hairline">
                <select
                  value={groupOrgId}
                  onChange={(e) => setGroupOrgId(e.target.value)}
                  className="rounded-md border border-hairline bg-canvas px-3 py-1.5 text-sm focus:outline-none focus:border-accent"
                >
                  <option value="">Select organisation</option>
                  {organisations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.org_name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  placeholder="Group name (e.g. Engineering)"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  className="rounded-md border border-hairline bg-canvas px-3 py-1.5 text-sm focus:outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md bg-accent hover:bg-accentHover text-white text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create Group
                </button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {groups.length === 0 ? (
                  <p className="text-xs text-inkMuted col-span-2">No groups available yet.</p>
                ) : (
                  groups.map((grp) => {
                    const isSelected = selectedGroup?.id === grp.id;
                    return (
                      <div
                        key={grp.id}
                        className={`p-3.5 rounded-md border space-y-2.5 transition-all duration-200 ${
                          isSelected
                            ? 'border-accent bg-teal-50/40 shadow-sm'
                            : 'border-hairline bg-canvas hover:border-stone-300'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleInspectGroup(grp.id)}
                          className="w-full text-left"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-sm">{grp.group_name}</span>
                            <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-surface border border-hairline text-inkMuted">
                              {grp.members_count} members
                            </span>
                          </div>
                          <div className="text-xs text-inkMuted mt-0.5">{grp.organisation_name}</div>
                          <div className="text-[11px] font-mono text-inkMuted mt-1 truncate">
                            {grp.id}
                          </div>
                        </button>

                        <div className="flex items-center gap-2 pt-1 border-t border-hairline/70">
                          <Link
                            to={`/messages/${grp.id}`}
                            onClick={() => setActiveGroupId(grp.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-hairline bg-surface hover:bg-mutedSurface text-xs font-medium"
                          >
                            <MessageSquare className="h-3 w-3 text-accent" />
                            Open Chat
                          </Link>
                          <Link
                            to={`/pert/${grp.id}`}
                            onClick={() => setActiveGroupId(grp.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-hairline bg-surface hover:bg-mutedSurface text-xs font-medium"
                          >
                            <GitBranch className="h-3 w-3 text-accent" />
                            Open PERT Graph
                          </Link>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {selectedGroup && (
                <div className="pt-4 border-t border-hairline space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">
                        Members of {selectedGroup.group_name}
                      </h3>
                      <p className="text-[11px] font-mono text-inkMuted">
                        Admin: @{selectedGroup.admin_username} | ID: {selectedGroup.id}
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleAddMember} className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Username to add"
                      value={memberUsername}
                      onChange={(e) => setMemberUsername(e.target.value)}
                      className="flex-1 min-w-[160px] rounded-md border border-hairline bg-canvas px-3 py-1.5 text-sm focus:outline-none focus:border-accent"
                    />
                    <select
                      value={memberRole}
                      onChange={(e) => setMemberRole(e.target.value as 'member' | 'admin')}
                      className="rounded-md border border-hairline bg-canvas px-3 py-1.5 text-sm focus:outline-none focus:border-accent"
                    >
                      <option value="member">member</option>
                      <option value="admin">admin</option>
                    </select>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-accent hover:bg-accentHover text-white text-xs font-medium"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Add Member
                    </button>
                  </form>

                  <div className="overflow-x-auto border border-hairline rounded-md">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-mutedSurface border-b border-hairline text-inkMuted">
                        <tr>
                          <th className="px-3 py-2 font-medium">Username</th>
                          <th className="px-3 py-2 font-medium">Email</th>
                          <th className="px-3 py-2 font-medium">Role</th>
                          <th className="px-3 py-2 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {members.map((m) => (
                          <tr key={m.id} className="bg-surface">
                            <td className="px-3 py-2 font-medium">@{m.username}</td>
                            <td className="px-3 py-2 text-inkMuted">{m.email}</td>
                            <td className="px-3 py-2">
                              <span className="font-mono px-1.5 py-0.5 rounded bg-mutedSurface border border-hairline">
                                {m.role}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => handleRemoveMember(m.username)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3 w-3" />
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Employee Directory Search */}
        <section className="bg-surface border border-hairline rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-accent" />
              <h2 className="text-base font-semibold">Employee Directory Search</h2>
            </div>
            <span className="text-[11px] font-mono text-inkMuted">
              Scoped strictly to your organisations and groups
            </span>
          </div>

          <form onSubmit={handleSearchEmployees} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              placeholder="Search username, name, or email..."
              value={empQuery}
              onChange={(e) => setEmpQuery(e.target.value)}
              className="sm:col-span-2 rounded-md border border-hairline bg-canvas px-3 py-1.5 text-sm focus:outline-none focus:border-accent"
            />
            <select
              value={empOrgFilter}
              onChange={(e) => setEmpOrgFilter(e.target.value)}
              className="rounded-md border border-hairline bg-canvas px-3 py-1.5 text-sm focus:outline-none focus:border-accent"
            >
              <option value="">All My Organisations</option>
              {organisations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.org_name}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <select
                value={empGroupFilter}
                onChange={(e) => setEmpGroupFilter(e.target.value)}
                className="flex-1 rounded-md border border-hairline bg-canvas px-3 py-1.5 text-sm focus:outline-none focus:border-accent min-w-0"
              >
                <option value="">All My Groups</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.group_name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={empLoading}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-accent hover:bg-accentHover text-white text-xs font-medium shrink-0 disabled:opacity-60"
              >
                <Search className="h-3.5 w-3.5" />
                {empLoading ? 'Searching...' : 'Search'}
              </button>
            </div>
          </form>

          {empSearched && (
            <div className="overflow-x-auto border border-hairline rounded-md animate-fade-in">
              {empResults.length === 0 ? (
                <div className="p-4 text-xs text-inkMuted">
                  No employees matched your search criteria inside your accessible organisations.
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-mutedSurface border-b border-hairline text-inkMuted">
                    <tr>
                      <th className="px-3 py-2 font-medium">Employee</th>
                      <th className="px-3 py-2 font-medium">Email</th>
                      <th className="px-3 py-2 font-medium">Organisations</th>
                      <th className="px-3 py-2 font-medium">Groups</th>
                      <th className="px-3 py-2 font-medium text-right">Quick Add</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {empResults.map((emp) => {
                      const fullName = `${emp.first_name} ${emp.last_name}`.trim();
                      const alreadyInSelectedGroup = selectedGroup
                        ? members.some((m) => m.username === emp.username)
                        : false;
                      return (
                        <tr key={emp.app_user_id} className="bg-surface">
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2">
                              {emp.avatar ? (
                                <img
                                  src={emp.avatar}
                                  alt={emp.username}
                                  className="h-6 w-6 rounded-full object-cover border border-hairline"
                                />
                              ) : (
                                <span className="h-6 w-6 rounded-full bg-mutedSurface border border-hairline flex items-center justify-center text-[10px] font-semibold uppercase text-inkMuted">
                                  {emp.username.slice(0, 1)}
                                </span>
                              )}
                              <div>
                                <div className="font-medium text-ink">@{emp.username}</div>
                                {fullName && <div className="text-[11px] text-inkMuted">{fullName}</div>}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-inkMuted">{emp.email}</td>
                          <td className="px-3 py-2 text-inkMuted">
                            {emp.organisations.map((o) => o.org_name).join(', ') || '-'}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap gap-1">
                              {emp.groups.map((g) => (
                                <span
                                  key={g.id}
                                  className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-mutedSurface border border-hairline"
                                >
                                  {g.group_name} ({g.role})
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right">
                            {selectedGroup ? (
                              alreadyInSelectedGroup ? (
                                <span className="text-[11px] font-mono text-inkMuted">In group</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleQuickAddEmployee(emp.username)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-hairline bg-mutedSurface hover:bg-surface text-xs font-medium text-ink"
                                >
                                  <UserPlus className="h-3 w-3 text-accent" />
                                  Add to {selectedGroup.group_name}
                                </button>
                              )
                            ) : (
                              <span className="text-[11px] text-inkMuted">Select group</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </section>
      </div>
    </AppLayout>
  );
}
