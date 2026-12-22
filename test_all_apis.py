"""
test_all_apis.py
============================================================================
Comprehensive test suite testing ALL APIs across Django REST API and
Node.js Socket.IO/MongoDB/Redis server.
"""

import sys
import json
import time
import requests

DJANGO_BASE = 'http://localhost:8000'
NODE_BASE = 'http://localhost:8080'

passed_tests = 0
failed_tests = 0

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

def test_header(category):
    print("\n" + "=" * 70)
    print(f"  {category}")
    print("=" * 70)

def assert_test(name, condition, details=""):
    global passed_tests, failed_tests
    if condition:
        passed_tests += 1
        print(f"  [PASS] {name} {details}")
    else:
        failed_tests += 1
        print(f"  [FAIL] {name} {details}")

def main():
    global passed_tests, failed_tests
    start_time = time.time()

    # ──────────────────────────────────────────────────────────────────────────
    # SECTION 1: DJANGO CORE & AUTH APIs
    # ──────────────────────────────────────────────────────────────────────────
    test_header("SECTION 1: DJANGO CORE & AUTH APIs")

    # 1.1 Swagger API Documentation
    try:
        r = requests.get(f"{DJANGO_BASE}/swagger/", timeout=5)
        assert_test("Django Swagger UI (/swagger/)", r.status_code == 200, f"(Status: {r.status_code})")
    except Exception as e:
        assert_test("Django Swagger UI (/swagger/)", False, f"(Error: {e})")

    # 1.2 JWT Token Obtain Pair (/core/api/token/)
    chunaid_token = None
    chunaid_refresh = None
    try:
        r = requests.post(f"{DJANGO_BASE}/core/api/token/", json={
            "username": "chunaid khan",
            "password": "TestPass123!"
        }, timeout=5)
        data = r.json()
        chunaid_token = data.get("access")
        chunaid_refresh = data.get("refresh")
        assert_test("JWT Token Obtain (/core/api/token/)", r.status_code == 200 and bool(chunaid_token), f"(Status: {r.status_code})")
    except Exception as e:
        assert_test("JWT Token Obtain (/core/api/token/)", False, f"(Error: {e})")

    # 1.3 JWT Token Refresh (/core/api/token/refresh/)
    try:
        r = requests.post(f"{DJANGO_BASE}/core/api/token/refresh/", json={
            "refresh": chunaid_refresh
        }, timeout=5)
        new_access = r.json().get("access")
        assert_test("JWT Token Refresh (/core/api/token/refresh/)", r.status_code == 200 and bool(new_access), f"(Status: {r.status_code})")
    except Exception as e:
        assert_test("JWT Token Refresh (/core/api/token/refresh/)", False, f"(Error: {e})")

    # 1.4 User Registration Validation (/core/api/register/)
    try:
        test_user = f"test_{int(time.time())}"
        r = requests.post(f"{DJANGO_BASE}/core/api/register/", json={
            "username": test_user,
            "email": f"{test_user}@example.com",
            "password": "TestPassword123!"
        }, timeout=25)
        # 201 Created or 200 with OTP initiated
        assert_test("User Registration Endpoint (/core/api/register/)", r.status_code in (200, 201), f"(Status: {r.status_code})")
    except Exception as e:
        assert_test("User Registration Endpoint (/core/api/register/)", False, f"(Error: {e})")

    # ──────────────────────────────────────────────────────────────────────────
    # SECTION 2: DJANGO ORGANISATION & GROUP APIs
    # ──────────────────────────────────────────────────────────────────────────
    test_header("SECTION 2: DJANGO ORGANISATION & GROUP APIs")

    auth_headers = {"Authorization": f"Bearer {chunaid_token}"}
    test_org_id = None
    test_group_id = None

    # 2.1 Register Organisation
    try:
        org_name = f"TestCorp_{int(time.time())}"
        r = requests.post(f"{DJANGO_BASE}/group/organisation/register/", json={
            "org_name": org_name,
            "bio": "Automated API Test Organisation"
        }, headers=auth_headers, timeout=5)
        data = r.json()
        test_org_id = data.get("id")
        assert_test("Register Organisation (/group/organisation/register/)", r.status_code == 201 and bool(test_org_id), f"(Org ID: {test_org_id})")
    except Exception as e:
        assert_test("Register Organisation (/group/organisation/register/)", False, f"(Error: {e})")

    # 2.2 Get Organisation Details
    if test_org_id:
        try:
            r = requests.get(f"{DJANGO_BASE}/group/organisation/{test_org_id}/", headers=auth_headers, timeout=5)
            assert_test("Get Organisation Details (/group/organisation/<id>/)", r.status_code == 200, f"(Status: {r.status_code})")
        except Exception as e:
            assert_test("Get Organisation Details (/group/organisation/<id>/)", False, f"(Error: {e})")

    # 2.3 Create Group
    if test_org_id:
        try:
            r = requests.post(f"{DJANGO_BASE}/group/create/", json={
                "organisation": test_org_id,
                "group_name": "API Test Squad"
            }, headers=auth_headers, timeout=5)
            data = r.json()
            test_group_id = data.get("id")
            assert_test("Create Group (/group/create/)", r.status_code == 201 and bool(test_group_id), f"(Group ID: {test_group_id})")
        except Exception as e:
            assert_test("Create Group (/group/create/)", False, f"(Error: {e})")

    # Use pre-existing Backend Engineering group if new group wasn't created
    active_group_id = test_group_id or "9005718a-0827-4bd7-82ba-51b5de8e4901"

    # 2.4 Get Group Details
    try:
        r = requests.get(f"{DJANGO_BASE}/group/{active_group_id}/", headers=auth_headers, timeout=5)
        assert_test("Get Group Details (/group/<id>/)", r.status_code == 200, f"(Status: {r.status_code})")
    except Exception as e:
        assert_test("Get Group Details (/group/<id>/)", False, f"(Error: {e})")

    # 2.5 Show Group Members
    try:
        r = requests.get(f"{DJANGO_BASE}/group/{active_group_id}/members/", headers=auth_headers, timeout=5)
        assert_test("Show Group Members (/group/<id>/members/)", r.status_code == 200 and isinstance(r.json(), list), f"(Member Count: {len(r.json())})")
    except Exception as e:
        assert_test("Show Group Members (/group/<id>/members/)", False, f"(Error: {e})")

    # 2.6 Add Member with Redis Sync (Demo / Production)
    try:
        # First ensure clean state
        requests.delete(f"{DJANGO_BASE}/group/demo/{active_group_id}/remove/jane_doe/", headers=auth_headers, timeout=5)
        r = requests.post(f"{DJANGO_BASE}/group/demo/{active_group_id}/add/jane_doe/", headers=auth_headers, timeout=5)
        data = r.json()
        assert_test("Add Member + Redis Sync (/group/demo/<id>/add/<user>/)", r.status_code == 201 and data.get("sadd_result") is True, f"(sadd_result: {data.get('sadd_result')})")
    except Exception as e:
        assert_test("Add Member + Redis Sync", False, f"(Error: {e})")

    # 2.7 Redis vs Postgres Inspect Endpoint
    try:
        r = requests.get(f"{DJANGO_BASE}/group/demo/{active_group_id}/redis-inspect/", headers=auth_headers, timeout=5)
        data = r.json()
        is_in_sync = data.get("is_in_sync")
        assert_test("Redis vs DB Inspect (/group/demo/<id>/redis-inspect/)", r.status_code == 200 and is_in_sync is True, f"(is_in_sync: {is_in_sync})")
    except Exception as e:
        assert_test("Redis vs DB Inspect", False, f"(Error: {e})")

    # 2.8 Remove Member with Redis SREM + Pub/Sub
    try:
        r = requests.delete(f"{DJANGO_BASE}/group/demo/{active_group_id}/remove/jane_doe/", headers=auth_headers, timeout=5)
        data = r.json()
        assert_test("Remove Member + Redis SREM (/group/demo/<id>/remove/<user>/)", r.status_code == 200 and data.get("srem_result") is True, f"(srem_result: {data.get('srem_result')})")
    except Exception as e:
        assert_test("Remove Member + Redis SREM", False, f"(Error: {e})")

    # ──────────────────────────────────────────────────────────────────────────
    # SECTION 3: NODE.JS REST & DIAGNOSTIC APIs
    # ──────────────────────────────────────────────────────────────────────────
    test_header("SECTION 3: NODE.JS REST & DIAGNOSTIC APIs")

    # 3.1 Node.js Health Endpoint
    try:
        r = requests.get(f"{NODE_BASE}/api/health", timeout=5)
        data = r.json()
        assert_test("Node.js Health API (/api/health)", r.status_code == 200 and data.get("status") == "ok" and data.get("mongo") is True and data.get("redis") == "connected", f"(Storage: {data.get('storage')}, Redis: {data.get('redis')})")
    except Exception as e:
        assert_test("Node.js Health API (/api/health)", False, f"(Error: {e})")

    # 3.2 Web App Frontend Serving
    try:
        r = requests.get(f"{NODE_BASE}/", timeout=5)
        assert_test("Web App UI Route (/)", r.status_code == 200 and "Synapse" in r.text, f"(HTML size: {len(r.text)} bytes)")
    except Exception as e:
        assert_test("Web App UI Route (/)", False, f"(Error: {e})")

    # 3.3 Node.js Auth Login Proxy
    try:
        r = requests.post(f"{NODE_BASE}/api/auth/login", json={
            "username": "chunaid khan",
            "password": "TestPass123!"
        }, timeout=5)
        data = r.json()
        assert_test("Node.js Login Proxy (/api/auth/login)", r.status_code == 200 and str(data.get("user_id")) == "6", f"(User ID: {data.get('user_id')})")
    except Exception as e:
        assert_test("Node.js Login Proxy (/api/auth/login)", False, f"(Error: {e})")

    # 3.4 Node.js Auth Refresh Proxy
    try:
        r = requests.post(f"{NODE_BASE}/api/auth/refresh", json={
            "refresh": chunaid_refresh
        }, timeout=5)
        data = r.json()
        assert_test("Node.js Refresh Proxy (/api/auth/refresh)", r.status_code == 200 and bool(data.get("access")), f"(Refreshed: {bool(data.get('access'))})")
    except Exception as e:
        assert_test("Node.js Refresh Proxy (/api/auth/refresh)", False, f"(Error: {e})")

    # 3.5 Node.js Redis Groups List
    try:
        r = requests.get(f"{NODE_BASE}/api/groups", timeout=5)
        data = r.json()
        groups = data.get("groups", [])
        assert_test("Node.js Groups API (/api/groups)", r.status_code == 200 and len(groups) > 0, f"(Groups in Redis: {len(groups)})")
    except Exception as e:
        assert_test("Node.js Groups API (/api/groups)", False, f"(Error: {e})")

    # 3.6 Node.js Group Members Inspection
    try:
        r = requests.get(f"{NODE_BASE}/api/groups/{active_group_id}/members", timeout=5)
        data = r.json()
        members = data.get("members", [])
        assert_test(f"Node.js Group Members (/api/groups/<id>/members)", r.status_code == 200 and isinstance(members, list), f"(Members in SET: {members})")
    except Exception as e:
        assert_test("Node.js Group Members", False, f"(Error: {e})")

    # ──────────────────────────────────────────────────────────────────────────
    # SECTION 4: KANBAN BOARDS, TASKS & AI AGENT APIS
    # ──────────────────────────────────────────────────────────────────────────
    test_header("SECTION 4: KANBAN BOARDS, TASKS & AI AGENT APIS")

    board_id = None
    column_todo_id = None
    column_done_id = None
    task_id = None
    agent_id = None

    # 4.1 Create Kanban Board with Auto-Generated Columns
    try:
        r = requests.post(f"{DJANGO_BASE}/tasks/groups/{active_group_id}/boards/", headers=auth_headers, json={
            "title": "Automated Integration Test Kanban",
            "description": "Board created by automated test suite",
            "auto_create_columns": True,
        }, timeout=5)
        data = r.json()
        board_id = data.get("id")
        columns = data.get("columns", [])
        assert_test("Create Kanban Board (/tasks/groups/<id>/boards/)", r.status_code == 201 and bool(board_id), f"(Board ID: {board_id}, Columns: {len(columns)})")
        for col in columns:
            if col["name"] == "To Do":
                column_todo_id = col["id"]
            elif col["name"] == "Done":
                column_done_id = col["id"]
    except Exception as e:
        assert_test("Create Kanban Board", False, f"(Error: {e})")

    # 4.2 Register AI Agent for Group
    try:
        r = requests.post(f"{DJANGO_BASE}/tasks/groups/{active_group_id}/agents/", headers=auth_headers, json={
            "name": "Integration Test Copilot",
            "role": "planner",
            "system_prompt": "You are a test assistant.",
            "model_name": "gemini-2.5-flash",
        }, timeout=5)
        data = r.json()
        agent_id = data.get("id")
        assert_test("Register AI Agent (/tasks/groups/<id>/agents/)", r.status_code == 201 and bool(agent_id), f"(Agent ID: {agent_id})")
    except Exception as e:
        assert_test("Register AI Agent", False, f"(Error: {e})")

    # 4.3 Create Task with Hybrid Assignment
    try:
        r = requests.post(f"{DJANGO_BASE}/tasks/boards/{board_id}/tasks/", headers=auth_headers, json={
            "title": "Implement Redis PubSub Verification",
            "description": "Ensure Redis events broadcast on Kanban task changes",
            "priority": "high",
            "column": column_todo_id,
            "assigned_agents": [agent_id] if agent_id else [],
        }, timeout=5)
        data = r.json()
        task_id = data.get("id")
        assert_test("Create Task with Hybrid Assignment (/tasks/boards/<id>/tasks/)", r.status_code == 201 and bool(task_id), f"(Task ID: {task_id})")
    except Exception as e:
        assert_test("Create Task", False, f"(Error: {e})")

    # 4.4 Move Task to Next Kanban Stage
    try:
        r = requests.post(f"{DJANGO_BASE}/tasks/{task_id}/move/", headers=auth_headers, json={
            "column_id": column_done_id,
            "position": 0,
        }, timeout=5)
        data = r.json()
        assert_test("Move Task to Next Kanban Column (/tasks/<id>/move/)", r.status_code == 200 and data.get("column_name") == "Done", f"(New Stage: {data.get('column_name')})")
    except Exception as e:
        assert_test("Move Task", False, f"(Error: {e})")

    # 4.5 AI Task Planner Decomposition
    try:
        r = requests.post(f"{DJANGO_BASE}/tasks/boards/{board_id}/ai-plan/", headers=auth_headers, json={
            "goal": "Build Automated Payment & Stripe Billing Workflow",
            "auto_create_tasks": False,
        }, timeout=5)
        data = r.json()
        tasks_count = data.get("tasks_count", 0)
        assert_test("AI Planner Decomposition (/tasks/boards/<id>/ai-plan/)", r.status_code == 200 and tasks_count > 0, f"(Decomposed into {tasks_count} subtasks)")
    except Exception as e:
        assert_test("AI Planner Decomposition", False, f"(Error: {e})")

    # 4.6 AI Copilot Task Assistance
    try:
        r = requests.post(f"{DJANGO_BASE}/tasks/{task_id}/ai-assist/", headers=auth_headers, json={
            "prompt": "How do we write automated tests for Redis Pub/Sub events in Python?",
        }, timeout=5)
        data = r.json()
        has_response = bool(data.get("response"))
        assert_test("AI Copilot Task Assistant (/tasks/<id>/ai-assist/)", r.status_code == 200 and has_response, f"(Guidance generated: {has_response})")
    except Exception as e:
        assert_test("AI Copilot Task Assistant", False, f"(Error: {e})")

    # ──────────────────────────────────────────────────────────────────────────
    # SUMMARY
    # ──────────────────────────────────────────────────────────────────────────
    elapsed = time.time() - start_time
    test_header("TEST SUMMARY")
    total_tests = passed_tests + failed_tests
    print(f"  Total Endpoints Tested : {total_tests}")
    print(f"  Passed Tests           : {passed_tests} [OK]")
    print(f"  Failed Tests           : {failed_tests} {'[FAILED]' if failed_tests else ''}")
    print(f"  Execution Time         : {elapsed:.2f} seconds")
    print("=" * 70)

    if failed_tests > 0:
        sys.exit(1)

if __name__ == "__main__":
    main()
