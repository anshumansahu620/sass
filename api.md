# SASS Platform — Django REST API Documentation

This document provides a comprehensive, production-grade reference for all API endpoints in the Django backend.

---

## Table of Contents

1. [Global Architecture & Conventions](#1-global-architecture--conventions)
   - [Base URL & Authentication](#base-url--authentication)
   - [Interactive Swagger & Documentation](#interactive-swagger--documentation)
   - [Standard Error Formats](#standard-error-formats)
2. [Authentication & User Management (`/core/api/`)](#2-authentication--user-management-coreapi)
   - [Register User](#1-register-user)
   - [Verify OTP](#2-verify-otp)
   - [Resend OTP](#3-resend-otp)
   - [Obtain JWT Token Pair (Login)](#4-obtain-jwt-token-pair-login)
   - [Refresh JWT Token](#5-refresh-jwt-token)
   - [Reset Password](#6-reset-password)
   - [Delete Account](#7-delete-account)
3. [Organisation & Workspace Group Management (`/group/`)](#3-organisation--workspace-group-management-group)
   - [Register Organisation](#1-register-organisation)
   - [Get Organisation Details](#2-get-organisation-details)
   - [Create Group](#3-create-group)
   - [Get Group Details](#4-get-group-details)
   - [List Group Members](#5-list-group-members)
   - [Add Member to Group](#6-add-member-to-group)
   - [Remove Member from Group](#7-remove-member-from-group)
   - [Demo: Real-time Member Sync & Redis Inspection](#8-demo-real-time-member-sync--redis-inspection)
4. [Kanban Boards & Stage Management (`/tasks/`)](#4-kanban-boards--stage-management-tasks)
   - [List Group Boards](#1-list-group-boards)
   - [Create Board](#2-create-board)
   - [Get Board Details](#3-get-board-details)
   - [Update Board](#4-update-board)
   - [Delete Board](#5-delete-board)
   - [List Board Columns/Stages](#6-list-board-columnsstages)
   - [Add Column/Stage to Board](#7-add-columnstage-to-board)
   - [Update Column/Stage](#8-update-columnstage)
   - [Delete Column/Stage](#9-delete-columnstage)
5. [Task Lifecycle & Employee Reporting (`/tasks/`)](#5-task-lifecycle--employee-reporting-tasks)
   - [List Tasks on Board](#1-list-tasks-on-board)
   - [Create Task](#2-create-task)
   - [Get Task Details](#3-get-task-details)
   - [Update Task Details](#4-update-task-details)
   - [Delete Task](#5-delete-task)
   - [Move Task Across Stages](#6-move-task-across-stages)
   - [Assign Users & AI Agents](#7-assign-users--ai-agents)
   - [Report Task Issue / Blocker (Employees)](#8-report-task-issue--blocker-employees)
   - [Report Task Completion / Submit for Review (Employees)](#9-report-task-completion--submit-for-review-employees)
   - [List Task Activities & Discussions](#10-list-task-activities--discussions)
   - [Post Comment to Task](#11-post-comment-to-task)
6. [Task Dependencies & AI Orchestration (`/tasks/`)](#6-task-dependencies--ai-orchestration-tasks)
   - [List Task Dependencies](#1-list-task-dependencies)
   - [Create Manual Task Dependency](#2-create-manual-task-dependency)
   - [Delete Task Dependency](#3-delete-task-dependency)
   - [List Group AI Agents](#4-list-group-ai-agents)
   - [Register Group AI Agent](#5-register-group-ai-agent)
   - [Get / Update / Delete AI Agent](#6-get--update--delete-ai-agent)
   - [AI Planner: Decompose Epic into Tasks](#7-ai-planner-decompose-epic-into-tasks)
   - [AI Dependency Analyzer: Suggest Prerequisites](#8-ai-dependency-analyzer-suggest-prerequisites)
   - [Group Admin: Apply Approved Dependencies](#9-group-admin-apply-approved-dependencies)
   - [AI Task Copilot: Contextual Assistance](#10-ai-task-copilot-contextual-assistance)

---

## 1. Global Architecture & Conventions

### Base URL & Authentication

- **Base URL**: `http://localhost:8000` (or your deployed API gateway domain)
- **Content-Type**: `application/json` (unless file upload is supported: `multipart/form-data`)
- **Authentication**: JWT Bearer Token (RFC 6750). Pass in the HTTP `Authorization` header:
  ```http
  Authorization: Bearer <your_access_token>
  ```
- **Rate Limits**:
  - Unauthenticated endpoints: `1000/day`
  - Login endpoint (`/core/api/token/`): `10/hour`

### Interactive Swagger & Documentation

- **Swagger UI**: `/swagger/` or `/`
- **ReDoc UI**: `/redoc/`
- **OpenAPI JSON Spec**: `/swagger.json`
- **OpenAPI YAML Spec**: `/swagger.yaml`
- **Django Admin**: `/admin/`

### Standard Error Formats

- **Validation Errors (`400 Bad Request`)**:
  ```json
  {
    "field_name": ["This field is required."]
  }
  ```
- **Permission Errors (`403 Forbidden`)**:
  ```json
  {
    "detail": "Only a Group Admin is authorized to perform this operation."
  }
  ```
- **Not Found Errors (`404 Not Found`)**:
  ```json
  {
    "error": "Task not found"
  }
  ```

---

## 2. Authentication & User Management (`/core/api/`)

### 1. Register User
Creates a new standard user account and corresponding `AppUser` profile. The account is set to inactive until email OTP verification.

- **URL**: `/core/api/register/`
- **Method**: `POST`
- **Permission**: `AllowAny`
- **Request Body**:
  ```json
  {
    "username": "alice",
    "email": "alice@example.com",
    "password": "Password123!",
    "avatar": "https://example.com/avatar.png"
  }
  ```
- **Response `201 Created`**:
  ```json
  {
    "message": "User created successfully",
    "user_id": 1
  }
  ```

---

### 2. Verify OTP
Verifies the 6-digit one-time passcode sent to the user's email upon registration and activates the user account (`is_active = True`).

- **URL**: `/core/api/verify-otp/`
- **Method**: `POST`
- **Permission**: `AllowAny`
- **Request Body**:
  ```json
  {
    "email": "alice@example.com",
    "otp": 123456
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "message": "Account verified"
  }
  ```
- **Errors**: `400 Bad Request` ("Invalid OTP" or "OTP expired"), `404 Not Found` ("User not found").

---

### 3. Resend OTP
Generates and sends a new one-time passcode to the user's email if the previous OTP expired.

- **URL**: `/core/api/resend-otp/`
- **Method**: `POST`
- **Permission**: `AllowAny`
- **Request Body**:
  ```json
  {
    "email": "alice@example.com"
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "message": "OTP sent successfully"
  }
  ```

---

### 4. Obtain JWT Token Pair (Login)
Authenticates credentials and returns a short-lived `access` token and a long-lived `refresh` token.

- **URL**: `/core/api/token/`
- **Method**: `POST`
- **Permission**: `AllowAny` (Rate-limited to 10 requests/hour)
- **Request Body**:
  ```json
  {
    "username": "alice",
    "password": "Password123!"
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "access": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refresh": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
  ```

---

### 5. Refresh JWT Token
Obtains a new access token using an unexpired refresh token.

- **URL**: `/core/api/token/refresh/`
- **Method**: `POST`
- **Permission**: `AllowAny`
- **Request Body**:
  ```json
  {
    "refresh": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "access": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
  ```

---

### 6. Reset Password
Changes the password of the currently authenticated user after validating their old password. Sends a security confirmation email.

- **URL**: `/core/api/reset-password/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`
- **Request Body**:
  ```json
  {
    "password": "OldPassword123!",
    "new_password": "NewStrongPassword456!"
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "message": "Password reset successful"
  }
  ```

---

### 7. Delete Account
Permanently removes the authenticated user's account and personal data after password confirmation.

- **URL**: `/core/api/delete-acc/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`
- **Request Body**:
  ```json
  {
    "password": "Password123!"
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "message": "Successfully deleted your account"
  }
  ```

---

## 3. Organisation & Workspace Group Management (`/group/`)

### 1. Register Organisation
Creates an enterprise Organisation. The calling authenticated user becomes the `owner`.

- **URL**: `/group/organisation/register/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`
- **Request Body**:
  ```json
  {
    "org_name": "Acme Technologies",
    "bio": "Enterprise Cloud Architecture",
    "logo": "https://example.com/logo.png"
  }
  ```
- **Response `201 Created`**:
  ```json
  {
    "id": "c7a0d4c8-3e54-4f51-b847-fcf81db6028a",
    "org_name": "Acme Technologies",
    "bio": "Enterprise Cloud Architecture",
    "logo": null
  }
  ```

---

### 2. Get Organisation Details
Retrieves details of an organisation by its UUID.

- **URL**: `/group/organisation/<uuid:params>/` (or `/group/organisation-details/<uuid:params>/`)
- **Method**: `GET`
- **Permission**: `IsAuthenticated`
- **Response `200 OK`**:
  ```json
  {
    "id": "c7a0d4c8-3e54-4f51-b847-fcf81db6028a",
    "owner": {
      "id": 1,
      "username": "alice",
      "email": "alice@example.com",
      "avatar": null
    },
    "org_name": "Acme Technologies",
    "bio": "Enterprise Cloud Architecture",
    "logo": null,
    "groups": [
      {
        "id": "e2b1f8c3-4d76-4f82-a931-1e9bf4380123",
        "group_name": "Platform Engineering"
      }
    ]
  }
  ```

---

### 3. Create Group
Creates a workspace Group within an organisation. The caller must be the **owner** of the parent organisation. The owner is automatically assigned as the `group_admin` and added with role `admin`.

- **URL**: `/group/create/` (or `/group/create-group/`)
- **Method**: `POST`
- **Permission**: `IsAuthenticated`
- **Request Body**:
  ```json
  {
    "organisation": "c7a0d4c8-3e54-4f51-b847-fcf81db6028a",
    "group_name": "Backend Engineering",
    "group_logo": null
  }
  ```
- **Response `201 Created`**:
  ```json
  {
    "id": "e2b1f8c3-4d76-4f82-a931-1e9bf4380123",
    "group_name": "Backend Engineering",
    "group_admin": {
      "id": 1,
      "username": "alice"
    },
    "created_at": "2026-11-10T12:00:00Z"
  }
  ```

---

### 4. Get Group Details
Retrieves group details and metadata by group UUID.

- **URL**: `/group/<uuid:params>/` (or `/group/group-details/<uuid:params>/`)
- **Method**: `GET`
- **Permission**: `IsAuthenticated`
- **Response `200 OK`**:
  ```json
  {
    "id": "e2b1f8c3-4d76-4f82-a931-1e9bf4380123",
    "group_name": "Backend Engineering",
    "group_logo": null,
    "group_admin": {
      "id": 1,
      "username": "alice"
    },
    "created_at": "2026-11-10T12:00:00Z"
  }
  ```

---

### 5. List Group Members
Lists all active human members and their roles in a group.

- **URL**: `/group/<uuid:params>/members/` (or `/group/show-members/<uuid:params>/`)
- **Method**: `GET`
- **Permission**: `IsAuthenticated`
- **Response `200 OK`**:
  ```json
  [
    {
      "id": 1,
      "user": {
        "id": 1,
        "username": "alice",
        "email": "alice@example.com"
      },
      "role": "admin",
      "joined_at": "2026-11-10T12:00:00Z"
    },
    {
      "id": 2,
      "user": {
        "id": 2,
        "username": "bob",
        "email": "bob@example.com"
      },
      "role": "member",
      "joined_at": "2026-11-10T12:05:00Z"
    }
  ]
  ```

---

### 6. Add Member to Group
Adds a registered user by username to a group. Caller must be a **Group Admin** or Organisation Owner. Synchronizes to Redis SET and publishes a membership event.

- **URL**: `/group/<uuid:params>/add-member/<str:username>/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated` (Admin required)
- **Request Body**:
  ```json
  {
    "role": "member"
  }
  ```
- **Response `201 Created`**:
  ```json
  {
    "id": 3,
    "group": "e2b1f8c3-4d76-4f82-a931-1e9bf4380123",
    "user": {
      "id": 3,
      "username": "charlie"
    },
    "role": "member",
    "joined_at": "2026-11-10T12:30:00Z"
  }
  ```

---

### 7. Remove Member from Group
Removes a member from a group. Caller must be a Group Admin. Removes the user from Postgres and Redis SET, publishing a kick event to connected WebSockets.

- **URL**: `/group/<uuid:params>/remove-member/<str:username>/`
- **Method**: `DELETE`
- **Permission**: `IsAuthenticated` (Admin required)
- **Response `200 OK`**:
  ```json
  {
    "detail": "User charlie has been removed from Backend Engineering."
  }
  ```

---

### 8. Demo: Real-time Member Sync & Redis Inspection

- **Demo Add**: `POST /group/demo/<group_id>/add/<username>/` — Adds user and returns Redis SET state.
- **Demo Remove**: `DELETE /group/demo/<group_id>/remove/<username>/` — Removes user and verifies Redis SREM.
- **Redis Inspect**: `GET /group/demo/<group_id>/redis-inspect/` — Verifies Postgres vs Redis synchronization status (`is_in_sync: true`).

---

## 4. Kanban Boards & Stage Management (`/tasks/`)

### 1. List Group Boards
Retrieves all Kanban boards configured for a workspace group.

- **URL**: `/tasks/groups/<uuid:group_id>/boards/`
- **Method**: `GET`
- **Permission**: `IsAuthenticated`, `IsGroupMember`
- **Response `200 OK`**:
  ```json
  [
    {
      "id": "97e68cf6-1111-4b13-92f6-3971946006f1",
      "group": "e2b1f8c3-4d76-4f82-a931-1e9bf4380123",
      "group_name": "Backend Engineering",
      "title": "Sprint 42",
      "description": "Core API and Database sprint",
      "created_by_username": "alice",
      "columns": [...],
      "tasks_count": 8,
      "created_at": "2026-11-10T12:00:00Z",
      "updated_at": "2026-11-10T12:00:00Z"
    }
  ]
  ```

---

### 2. Create Board
Creates a new Kanban board for a group. When `auto_create_columns: true` (default), initializes standard stages: *Backlog*, *To Do*, *In Progress*, *In Review*, and *Done*.

- **URL**: `/tasks/groups/<uuid:group_id>/boards/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Request Body**:
  ```json
  {
    "title": "Q4 Infrastructure Sprint",
    "description": "Kubernetes migration and database sharding",
    "auto_create_columns": true
  }
  ```
- **Response `201 Created`**: Returns [`KanbanBoardDetailsSerializer`](file:///d:/django-project/sass/src/tasks/serializers.py#L267)
- **Real-Time Event**: `BOARD_CREATED`

---

### 3. Get Board Details
Retrieves complete board details, nested column stages, and active task counters.

- **URL**: `/tasks/boards/<uuid:board_id>/`
- **Method**: `GET`
- **Permission**: `IsAuthenticated`, `IsGroupMember`
- **Response `200 OK`**: Returns board schema with nested column definitions.

---

### 4. Update Board
Updates a board's title or description.

- **URL**: `/tasks/boards/<uuid:board_id>/`
- **Method**: `PATCH`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Request Body**:
  ```json
  {
    "title": "Updated Sprint Title",
    "description": "Updated sprint objectives"
  }
  ```
- **Response `200 OK`**: Returns updated board representation.

---

### 5. Delete Board
Deletes a Kanban board and all associated columns, tasks, and dependencies.

- **URL**: `/tasks/boards/<uuid:board_id>/`
- **Method**: `DELETE`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Response `204 No Content`**
- **Real-Time Event**: `BOARD_DELETED`

---

### 6. List Board Columns/Stages
Lists all columns (workflow stages) configured for a board, ordered by `order`.

- **URL**: `/tasks/boards/<uuid:board_id>/columns/`
- **Method**: `GET`
- **Permission**: `IsAuthenticated`, `IsGroupMember`
- **Response `200 OK`**:
  ```json
  [
    {
      "id": "c1-uuid",
      "board": "board-uuid",
      "name": "Backlog",
      "order": 0,
      "is_completed_stage": false,
      "tasks_count": 3,
      "created_at": "2026-11-10T12:00:00Z"
    },
    {
      "id": "c2-uuid",
      "board": "board-uuid",
      "name": "To Do",
      "order": 1,
      "is_completed_stage": false,
      "tasks_count": 2,
      "created_at": "2026-11-10T12:00:00Z"
    }
  ]
  ```

---

### 7. Add Column/Stage to Board
Adds a custom stage/column to a Kanban board (e.g., "QA Testing", "Staging").

- **URL**: `/tasks/boards/<uuid:board_id>/columns/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Request Body**:
  ```json
  {
    "name": "QA Testing",
    "order": 3,
    "is_completed_stage": false
  }
  ```
- **Response `201 Created`**: Returns created column object.
- **Real-Time Event**: `COLUMN_CREATED`

---

### 8. Update Column/Stage
Reorders, renames, or alters the `is_completed_stage` flag of a Kanban column.

- **URL**: `/tasks/columns/<uuid:column_id>/`
- **Method**: `PATCH`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Request Body**:
  ```json
  {
    "name": "Verification & Review",
    "order": 4
  }
  ```
- **Response `200 OK`**: Returns updated column object.

---

### 9. Delete Column/Stage
Deletes a column from a Kanban board.

- **URL**: `/tasks/columns/<uuid:column_id>/`
- **Method**: `DELETE`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Response `204 No Content`**
- **Real-Time Event**: `COLUMN_DELETED`

---

## 5. Task Lifecycle & Employee Reporting (`/tasks/`)

### 1. List Tasks on Board
Lists all active (unarchived) tasks on a board. Supports optional query parameters.

- **URL**: `/tasks/boards/<uuid:board_id>/tasks/`
- **Method**: `GET`
- **Permission**: `IsAuthenticated`, `IsGroupMember`
- **Query Parameters**:
  - `column_id`: Filter tasks belonging to a specific column stage.
  - `priority`: Filter tasks by priority (`low`, `medium`, `high`, `urgent`).
- **Response `200 OK`**: Array of detailed task objects including assignees, blocker links, and subtask counters.

---

### 2. Create Task
Creates a new task on a board. If `column` is omitted, defaults to the first non-completed column.

- **URL**: `/tasks/boards/<uuid:board_id>/tasks/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only; prevents unauthorized task tampering)
- **Request Body**:
  ```json
  {
    "title": "Build Social Authentication Endpoints",
    "description": "Implement Google & GitHub OAuth2 token exchange views.",
    "priority": "high",
    "column": "col-uuid",
    "assigned_users": [1, 2],
    "assigned_agents": ["agent-uuid"],
    "due_date": "2026-11-20T18:00:00Z"
  }
  ```
- **Response `201 Created`**: Returns full task details.
- **Real-Time Event**: `TASK_CREATED`

---

### 3. Get Task Details
Retrieves complete details of a single task, resolving all incoming blocking dependencies, outgoing blocked tasks, assigned users, and AI agents.

- **URL**: `/tasks/<uuid:task_id>/`
- **Method**: `GET`
- **Permission**: `IsAuthenticated`, `IsGroupMember`
- **Response `200 OK`**:
  ```json
  {
    "id": "task-uuid",
    "board": "board-uuid",
    "column": "col-uuid",
    "column_name": "In Progress",
    "is_completed": false,
    "title": "Build Social Authentication Endpoints",
    "description": "Implement Google & GitHub OAuth2 token exchange views.",
    "priority": "high",
    "position": 0,
    "created_by_username": "alice",
    "assigned_user_details": [
      {
        "id": 2,
        "username": "bob",
        "email": "bob@example.com",
        "avatar": null
      }
    ],
    "assigned_agent_details": [
      {
        "id": "agent-uuid",
        "name": "Copilot Assistant",
        "role": "assistant",
        "avatar": null
      }
    ],
    "subtasks_count": 0,
    "dependencies": [
      {
        "id": "dep-uuid",
        "depends_on_id": "other-task-uuid",
        "title": "Design Database Schema",
        "dependency_type": "blocks"
      }
    ],
    "blocking_tasks": [],
    "due_date": "2026-11-20T18:00:00Z",
    "is_archived": false,
    "created_at": "2026-11-10T12:00:00Z",
    "updated_at": "2026-11-10T12:15:00Z"
  }
  ```

---

### 4. Update Task Details
Updates task fields (title, description, priority, due date, archive state).

- **URL**: `/tasks/<uuid:task_id>/`
- **Method**: `PATCH`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (**Tamper-Proof**: Employees cannot alter task definitions; returns `403 Forbidden`)
- **Request Body**:
  ```json
  {
    "priority": "urgent",
    "due_date": "2026-11-15T18:00:00Z"
  }
  ```
- **Response `200 OK`**: Returns updated task details.
- **Real-Time Event**: `TASK_UPDATED`

---

### 5. Delete Task
Permanently deletes a task.

- **URL**: `/tasks/<uuid:task_id>/`
- **Method**: `DELETE`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Response `204 No Content`**
- **Real-Time Event**: `TASK_DELETED`

---

### 6. Move Task Across Stages
Moves a task to a target column and sets its vertical ordering index.

- **URL**: `/tasks/<uuid:task_id>/move/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (**Tamper-Proof**: Prevents arbitrary drag-and-drop by employees without admin sign-off; employees use completion reporting instead)
- **Request Body**:
  ```json
  {
    "column_id": "destination-col-uuid",
    "position": 1
  }
  ```
- **Response `200 OK`**: Returns task with updated stage.
- **Real-Time Event**: `TASK_MOVED`

---

### 7. Assign Users & AI Agents
Assigns or unassigns human users and AI agent personas to a task.

- **URL**: `/tasks/<uuid:task_id>/assign/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Request Body**:
  ```json
  {
    "user_ids": [2],
    "agent_ids": ["agent-uuid"],
    "action": "set"
  }
  ```
  - `action`: `"set"` (overwrites), `"add"` (appends), or `"remove"` (unassigns).
- **Response `200 OK`**: Returns updated task details.
- **Real-Time Event**: `TASK_ASSIGNED`

---

### 8. Report Task Issue / Blocker (Employees)
Allows employees and members to report a blocker or problem without altering core task fields.

- **URL**: `/tasks/<uuid:task_id>/report-issue/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupMember`
- **Request Body**:
  ```json
  {
    "issue_type": "blocker",
    "title": "Missing Stripe Test Keys",
    "description": "Cannot complete checkout flow validation without webhook secret keys.",
    "severity": "critical"
  }
  ```
  - `issue_type`: `"blocker"`, `"bug"`, `"clarification"`, or `"other"`.
  - `severity`: `"low"`, `"medium"`, `"high"`, or `"critical"`.
- **Response `201 Created`**:
  ```json
  {
    "detail": "Issue reported successfully.",
    "activity": {
      "id": "activity-uuid",
      "task": "task-uuid",
      "username": "bob",
      "action_type": "issue_reported",
      "action_type_display": "Issue Reported",
      "message": "[BLOCKER - CRITICAL] Missing Stripe Test Keys: Cannot complete checkout flow...",
      "metadata": {
        "issue_type": "blocker",
        "severity": "critical",
        "reported_by": "bob"
      },
      "created_at": "2026-11-10T14:00:00Z"
    }
  }
  ```
- **Real-Time Event**: `TASK_ISSUE_REPORTED` (Instantly alerts the Group Admin UI)

---

### 9. Report Task Completion / Submit for Review (Employees)
Allows employees to submit finished work. Automatically transitions the task to the **"In Review"** stage rather than marking it "Done", preserving administrative governance.

- **URL**: `/tasks/<uuid:task_id>/report-completion/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupMember`
- **Request Body**:
  ```json
  {
    "summary": "Completed OAuth login endpoints, unit tests, and JWT token rotation.",
    "pull_request_url": "https://github.com/myorg/project/pull/42",
    "notes": "Verified expired token refresh and rate limit responses."
  }
  ```
- **Response `200 OK`**: Returns updated task representation now located in "In Review" stage.
- **Real-Time Event**: `TASK_COMPLETION_REPORTED`

---

### 10. List Task Activities & Discussions
Retrieves chronological audit logs, stage changes, employee issue reports, and user comments for a task.

- **URL**: `/tasks/<uuid:task_id>/activities/`
- **Method**: `GET`
- **Permission**: `IsAuthenticated`, `IsGroupMember`
- **Response `200 OK`**: Array of activity logs ordered from newest to oldest.

---

### 11. Post Comment to Task
Adds a user discussion message or note to a task's activity log.

- **URL**: `/tasks/<uuid:task_id>/activities/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupMember`
- **Request Body**:
  ```json
  {
    "message": "PR #42 is ready for review by the lead engineer."
  }
  ```
- **Response `201 Created`**:
  ```json
  {
    "id": "log-uuid",
    "task": "task-uuid",
    "username": "bob",
    "action_type": "comment",
    "action_type_display": "Comment",
    "message": "PR #42 is ready for review by the lead engineer.",
    "created_at": "2026-11-10T14:10:00Z"
  }
  ```
- **Real-Time Event**: `TASK_COMMENT_ADDED`

---

## 6. Task Dependencies & AI Orchestration (`/tasks/`)

### 1. List Task Dependencies
Lists all tasks that are blocking a specific task.

- **URL**: `/tasks/<uuid:task_id>/dependencies/`
- **Method**: `GET`
- **Permission**: `IsAuthenticated`, `IsGroupMember`
- **Response `200 OK`**: Array of dependency objects with prerequisite task titles.

---

### 2. Create Manual Task Dependency
Manually links a prerequisite task. Both tasks must belong to the same board.

- **URL**: `/tasks/<uuid:task_id>/dependencies/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Request Body**:
  ```json
  {
    "depends_on_task_id": "prerequisite-task-uuid",
    "dependency_type": "blocks"
  }
  ```
  - `dependency_type`: `"blocks"` or `"related"`.
- **Response `201 Created`**: Returns created dependency link.

---

### 3. Delete Task Dependency
Removes a prerequisite blocker link.

- **URL**: `/tasks/<uuid:task_id>/dependencies/?dependency_id=<dependency_uuid>`
- **Method**: `DELETE`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Response `204 No Content`**

---

### 4. List Group AI Agents
Lists all configured AI agent personas for a group (e.g., Task Planner, Dependency Analyzer, Copilot).

- **URL**: `/tasks/groups/<uuid:group_id>/agents/`
- **Method**: `GET`
- **Permission**: `IsAuthenticated`, `IsGroupMember`
- **Response `200 OK`**: Array of Agent configurations.

---

### 5. Register Group AI Agent
Registers a new AI agent persona for a group.

- **URL**: `/tasks/groups/<uuid:group_id>/agents/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Request Body**:
  ```json
  {
    "name": "DevOps Architect Bot",
    "role": "planner",
    "system_prompt": "You are a DevOps architect decomposing infrastructure workflows.",
    "model_name": "gemini-2.5-flash",
    "avatar": "https://example.com/bot.png",
    "is_active": true
  }
  ```
- **Response `201 Created`**: Returns registered Agent record.

---

### 6. Get / Update / Delete AI Agent
- **Get Agent**: `GET /tasks/agents/<uuid:agent_id>/` — `IsGroupMember`
- **Update Agent**: `PATCH /tasks/agents/<uuid:agent_id>/` — `IsGroupAdmin`
- **Delete Agent**: `DELETE /tasks/agents/<uuid:agent_id>/` — `IsGroupAdmin`

---

### 7. AI Planner: Decompose Epic into Tasks
Decomposes a high-level feature or goal into structured Kanban tasks with suggested priorities and sequence dependencies.

- **URL**: `/tasks/boards/<uuid:board_id>/ai-plan/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Request Body**:
  ```json
  {
    "goal": "Build JWT User Authentication and Profile Management",
    "agent_id": "optional-agent-uuid",
    "auto_create_tasks": true
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "goal": "Build JWT User Authentication and Profile Management",
    "agent": "AI Planner",
    "tasks_count": 4,
    "auto_created": true,
    "planned_tasks": [
      {
        "title": "Design User & Auth Database Schema",
        "description": "Establish tables for credentials and refresh tokens.",
        "priority": "high",
        "depends_on_indices": []
      },
      {
        "title": "Implement JWT & Token Rotation Endpoints",
        "description": "Expose login, signup, refresh, and logout REST views.",
        "priority": "high",
        "depends_on_indices": [0]
      }
    ],
    "created_tasks": [
      {
        "id": "new-task-uuid-1",
        "title": "Design User & Auth Database Schema",
        "priority": "high",
        "column_name": "To Do"
      }
    ]
  }
  ```
- **Real-Time Event**: `AI_PLAN_GENERATED`

---

### 8. AI Dependency Analyzer: Suggest Prerequisites
Scans board tasks, applies architectural lifecycle weighting, and executes a **Depth-First Search (DFS)** graph cycle detection algorithm. **Advisory suggestions only** — leaves control in Group Admin's hands.

- **URL**: `/tasks/boards/<uuid:board_id>/ai-analyze-dependencies/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Request Body**:
  ```json
  {
    "agent_id": "optional-agent-uuid",
    "auto_link": false
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "board_id": "board-uuid",
    "total_tasks_analyzed": 6,
    "suggested_dependencies": [
      {
        "task_id": "task-2-uuid",
        "task_title": "Build User Profile Frontend",
        "depends_on_id": "task-1-uuid",
        "depends_on_title": "Design Database Schema",
        "reason": "Prerequisite phase detected: 'Design Database Schema' precedes 'Build User Profile Frontend'."
      }
    ],
    "detected_cycles": [],
    "has_cycles": false,
    "auto_linked": false,
    "created_dependencies": []
  }
  ```
- **Real-Time Event**: `AI_DEPENDENCY_ANALYSIS`

---

### 9. Group Admin: Apply Approved Dependencies
Explicitly commits dependencies that the Group Admin reviewed and approved from the AI suggestions.

- **URL**: `/tasks/boards/<uuid:board_id>/apply-dependencies/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupAdmin` (Group Admin only)
- **Request Body**:
  ```json
  {
    "approved_dependencies": [
      {
        "task_id": "task-2-uuid",
        "depends_on_id": "task-1-uuid",
        "dependency_type": "blocks"
      }
    ]
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "detail": "1 dependencies applied successfully.",
    "applied": [
      {
        "id": "new-dep-uuid",
        "task_id": "task-2-uuid",
        "task_title": "Build User Profile Frontend",
        "depends_on_id": "task-1-uuid",
        "depends_on_title": "Design Database Schema",
        "dependency_type": "blocks",
        "created": true
      }
    ],
    "errors": []
  }
  ```
- **Real-Time Event**: `DEPENDENCIES_APPLIED`

---

### 10. AI Task Copilot: Contextual Assistance
Provides contextual engineering guidance, pre-flight dependency alerts, checklists, and acceptance criteria for a specific task.

- **URL**: `/tasks/<uuid:task_id>/ai-assist/`
- **Method**: `POST`
- **Permission**: `IsAuthenticated`, `IsGroupMember` (Members & Admins)
- **Request Body**:
  ```json
  {
    "prompt": "What composite indexes should I create for high-concurrency read queries?",
    "agent_id": "optional-agent-uuid"
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "task_id": "task-uuid",
    "task_title": "Optimize Postgres Queries",
    "prompt": "What composite indexes should I create for high-concurrency read queries?",
    "response": "### AI Assistant Guidance for: Optimize Postgres Queries\n\n**Current Status:** In Progress...\n#### Recommended Implementation Checklist:\n1. Pre-flight Check...",
    "activity_id": "activity-uuid",
    "created_at": "2026-11-10T14:20:00Z"
  }
  ```
- **Real-Time Event**: `AI_ASSIST_RESPONSE`

