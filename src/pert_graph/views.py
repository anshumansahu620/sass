from collections import defaultdict, deque
import math
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_yasg.utils import swagger_auto_schema
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from group.models import Group
from .models import Objective, Node, Edge, is_user_in_group
from .permissions import get_app_user, IsPertGroupMember, IsCreatorOrGroupAdmin
from .serializers import ObjectiveSerializer, NodeSerializer, EdgeSerializer


def _compute_pert_schedule(objective: Objective):
    """Compute forward/backward PERT schedule and critical path for an Objective."""
    nodes = list(objective.nodes.select_related('creator__user').order_by('created_at', 'id'))
    edges = list(objective.edges.select_related('predecessor', 'successor').order_by('created_at', 'id'))

    node_map = {n.id: n for n in nodes}
    preds = defaultdict(list)
    succs = defaultdict(list)
    in_degree = {n.id: 0 for n in nodes}

    for e in edges:
        if e.predecessor_id in node_map and e.successor_id in node_map:
            succs[e.predecessor_id].append(e.successor_id)
            preds[e.successor_id].append(e.predecessor_id)
            in_degree[e.successor_id] += 1

    # Kahn's topological sort
    queue = deque([nid for nid, deg in in_degree.items() if deg == 0])
    topo_order = []
    while queue:
        nid = queue.popleft()
        topo_order.append(nid)
        for nxt in succs[nid]:
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                queue.append(nxt)

    es = {}
    ef = {}
    for nid in topo_order:
        if not preds[nid]:
            es[nid] = 0.0
        else:
            es[nid] = max(ef[p] for p in preds[nid])
        ef[nid] = round(es[nid] + node_map[nid].expected_time, 4)

    project_duration = round(max(ef.values(), default=0.0), 4)

    ls = {}
    lf = {}
    for nid in reversed(topo_order):
        if not succs[nid]:
            lf[nid] = project_duration
        else:
            lf[nid] = min(ls[s] for s in succs[nid])
        ls[nid] = round(lf[nid] - node_map[nid].expected_time, 4)

    node_results = []
    critical_node_ids = set()
    for nid in topo_order:
        n = node_map[nid]
        slack = round(ls[nid] - es[nid], 4)
        is_critical = abs(slack) < 1e-4
        if is_critical:
            critical_node_ids.add(nid)
        node_results.append({
            'id': str(n.id),
            'title': n.title,
            'description': n.description,
            'optimistic_time': n.optimistic_time,
            'most_likely_time': n.most_likely_time,
            'pessimistic_time': n.pessimistic_time,
            'expected_time': n.expected_time,
            'variance': n.variance,
            'earliest_start': round(es[nid], 4),
            'earliest_finish': ef[nid],
            'latest_start': ls[nid],
            'latest_finish': round(lf[nid], 4),
            'slack': slack,
            'is_critical': is_critical,
        })

    # Reconstruct one representative critical path from start to finish
    critical_path = []
    critical_path_ids = []
    if topo_order:
        memo_reach_end = {}

        def reaches_project_end(nid):
            if nid in memo_reach_end:
                return memo_reach_end[nid]
            if not succs[nid]:
                res = abs(ef[nid] - project_duration) < 1e-4
                memo_reach_end[nid] = res
                return res
            res = any(
                nxt in critical_node_ids
                and abs(ef[nid] - es[nxt]) < 1e-4
                and reaches_project_end(nxt)
                for nxt in succs[nid]
            )
            memo_reach_end[nid] = res
            return res

        cur = next(
            (
                nid
                for nid in topo_order
                if nid in critical_node_ids and abs(es[nid]) < 1e-4 and reaches_project_end(nid)
            ),
            None,
        )
        while cur is not None:
            critical_path_ids.append(cur)
            critical_path.append({'id': str(cur), 'title': node_map[cur].title})
            cur = next(
                (
                    nxt
                    for nxt in succs[cur]
                    if nxt in critical_node_ids
                    and abs(ef[cur] - es[nxt]) < 1e-4
                    and reaches_project_end(nxt)
                ),
                None,
            )

    project_variance = round(sum(node_map[nid].variance for nid in critical_node_ids), 4)
    cp_variance = round(sum(node_map[nid].variance for nid in critical_path_ids), 4)

    return {
        'objective': ObjectiveSerializer(objective).data,
        'project_expected_duration': project_duration,
        'critical_path_variance': cp_variance,
        'critical_path_std_dev': round(math.sqrt(cp_variance), 4) if cp_variance > 0 else 0.0,
        'all_critical_node_variance': project_variance,
        'critical_path': critical_path,
        'nodes': node_results,
        'edges': EdgeSerializer(edges, many=True).data,
    }


class GroupObjectivesView(APIView):
    permission_classes = [IsAuthenticated, IsPertGroupMember]

    @swagger_auto_schema(
        operation_summary="List PERT objectives for a group (Group members only)",
        responses={200: ObjectiveSerializer(many=True)},
    )
    def get(self, request, group_id):
        group = get_object_or_404(Group.objects.select_related('organisation'), id=group_id)
        self.check_object_permissions(request, group)
        objectives = group.objectives.select_related('creator__user', 'group').order_by('-created_at')
        return Response(ObjectiveSerializer(objectives, many=True).data, status=status.HTTP_200_OK)

    @swagger_auto_schema(
        operation_summary="Create a PERT objective in a group (Group members only)",
        request_body=ObjectiveSerializer,
        responses={201: ObjectiveSerializer},
    )
    def post(self, request, group_id):
        group = get_object_or_404(Group.objects.select_related('organisation'), id=group_id)
        self.check_object_permissions(request, group)
        app_user = get_app_user(request)

        serializer = ObjectiveSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        try:
            objective = serializer.save(group=group, creator=app_user)
        except DjangoValidationError as exc:
            return Response({'error': exc.messages}, status=status.HTTP_400_BAD_REQUEST)

        return Response(ObjectiveSerializer(objective).data, status=status.HTTP_201_CREATED)


class ObjectiveDetailView(APIView):
    permission_classes = [IsAuthenticated, IsCreatorOrGroupAdmin]

    @swagger_auto_schema(operation_summary="Get a PERT objective (Group members only)")
    def get(self, request, objective_id):
        objective = get_object_or_404(
            Objective.objects.select_related('group__organisation', 'creator__user'),
            id=objective_id,
        )
        self.check_object_permissions(request, objective)
        return Response(ObjectiveSerializer(objective).data, status=status.HTTP_200_OK)

    @swagger_auto_schema(
        operation_summary="Update a PERT objective (Creator or Group Admin)",
        request_body=ObjectiveSerializer,
    )
    def patch(self, request, objective_id):
        objective = get_object_or_404(
            Objective.objects.select_related('group__organisation', 'creator__user'),
            id=objective_id,
        )
        self.check_object_permissions(request, objective)
        serializer = ObjectiveSerializer(objective, data=request.data, partial=True)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        try:
            serializer.save()
        except DjangoValidationError as exc:
            return Response({'error': exc.messages}, status=status.HTTP_400_BAD_REQUEST)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @swagger_auto_schema(operation_summary="Delete a PERT objective (Creator or Group Admin)")
    def delete(self, request, objective_id):
        objective = get_object_or_404(
            Objective.objects.select_related('group__organisation', 'creator__user'),
            id=objective_id,
        )
        self.check_object_permissions(request, objective)
        objective.delete()
        return Response({'detail': 'Objective deleted.'}, status=status.HTTP_204_NO_CONTENT)


class ObjectiveNodesView(APIView):
    permission_classes = [IsAuthenticated, IsPertGroupMember]

    @swagger_auto_schema(
        operation_summary="List nodes of a PERT objective (Group members only)",
        responses={200: NodeSerializer(many=True)},
    )
    def get(self, request, objective_id):
        objective = get_object_or_404(Objective.objects.select_related('group__organisation'), id=objective_id)
        self.check_object_permissions(request, objective)
        nodes = objective.nodes.select_related('creator__user').order_by('created_at')
        return Response(NodeSerializer(nodes, many=True).data, status=status.HTTP_200_OK)

    @swagger_auto_schema(
        operation_summary="Register/create a PERT node under an objective (Group members only)",
        request_body=NodeSerializer,
        responses={201: NodeSerializer},
    )
    def post(self, request, objective_id):
        objective = get_object_or_404(Objective.objects.select_related('group__organisation'), id=objective_id)
        self.check_object_permissions(request, objective)
        app_user = get_app_user(request)

        # Reject attempts to bind to a different objective in body
        body_obj_id = request.data.get('objective')
        if body_obj_id and str(body_obj_id) != str(objective.id):
            return Response(
                {'error': 'Objective in payload does not match URL objective_id.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = NodeSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        try:
            node = serializer.save(objective=objective, creator=app_user)
        except DjangoValidationError as exc:
            return Response({'error': exc.messages}, status=status.HTTP_400_BAD_REQUEST)

        return Response(NodeSerializer(node).data, status=status.HTTP_201_CREATED)


class NodeDetailView(APIView):
    permission_classes = [IsAuthenticated, IsCreatorOrGroupAdmin]

    @swagger_auto_schema(operation_summary="Get a PERT node (Group members only)")
    def get(self, request, node_id):
        node = get_object_or_404(
            Node.objects.select_related('objective__group__organisation', 'creator__user'),
            id=node_id,
        )
        self.check_object_permissions(request, node)
        return Response(NodeSerializer(node).data, status=status.HTTP_200_OK)

    @swagger_auto_schema(
        operation_summary="Update a PERT node (Creator or Group Admin)",
        request_body=NodeSerializer,
    )
    def patch(self, request, node_id):
        node = get_object_or_404(
            Node.objects.select_related('objective__group__organisation', 'creator__user'),
            id=node_id,
        )
        self.check_object_permissions(request, node)
        serializer = NodeSerializer(node, data=request.data, partial=True)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        try:
            serializer.save()
        except DjangoValidationError as exc:
            return Response({'error': exc.messages}, status=status.HTTP_400_BAD_REQUEST)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @swagger_auto_schema(operation_summary="Delete a PERT node (Creator or Group Admin)")
    def delete(self, request, node_id):
        node = get_object_or_404(
            Node.objects.select_related('objective__group__organisation', 'creator__user'),
            id=node_id,
        )
        self.check_object_permissions(request, node)
        node.delete()
        return Response({'detail': 'Node deleted.'}, status=status.HTTP_204_NO_CONTENT)


class ObjectiveEdgesView(APIView):
    permission_classes = [IsAuthenticated, IsPertGroupMember]

    @swagger_auto_schema(
        operation_summary="List edges of a PERT objective (Group members only)",
        responses={200: EdgeSerializer(many=True)},
    )
    def get(self, request, objective_id):
        objective = get_object_or_404(Objective.objects.select_related('group__organisation'), id=objective_id)
        self.check_object_permissions(request, objective)
        edges = objective.edges.select_related('predecessor', 'successor', 'creator__user').order_by('created_at')
        return Response(EdgeSerializer(edges, many=True).data, status=status.HTTP_200_OK)

    @swagger_auto_schema(
        operation_summary="Create a PERT dependency edge with group, cross-objective, and DAG cycle checks",
        request_body=EdgeSerializer,
        responses={201: EdgeSerializer},
    )
    @transaction.atomic
    def post(self, request, objective_id):
        objective = get_object_or_404(
            Objective.objects.select_for_update().select_related('group__organisation'),
            id=objective_id,
        )
        self.check_object_permissions(request, objective)
        app_user = get_app_user(request)

        # Reject attempts to bind to a different objective in body
        body_obj_id = request.data.get('objective')
        if body_obj_id and str(body_obj_id) != str(objective.id):
            return Response(
                {'error': 'Objective in payload does not match URL objective_id.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not is_user_in_group(objective.group, app_user):
            return Response(
                {'detail': 'Creator does not belong to this group.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = EdgeSerializer(data=request.data, context={'objective': objective})
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        try:
            edge = serializer.save(objective=objective, creator=app_user)
        except DjangoValidationError as exc:
            return Response({'error': exc.messages}, status=status.HTTP_400_BAD_REQUEST)

        return Response(EdgeSerializer(edge).data, status=status.HTTP_201_CREATED)


class EdgeDetailView(APIView):
    permission_classes = [IsAuthenticated, IsCreatorOrGroupAdmin]

    @swagger_auto_schema(operation_summary="Delete a PERT edge (Creator, Objective Creator, or Group Admin)")
    def delete(self, request, edge_id):
        edge = get_object_or_404(
            Edge.objects.select_related('objective__group__organisation', 'creator__user'),
            id=edge_id,
        )
        self.check_object_permissions(request, edge)
        edge.delete()
        return Response({'detail': 'Edge deleted.'}, status=status.HTTP_204_NO_CONTENT)


class ObjectivePertGraphView(APIView):
    permission_classes = [IsAuthenticated, IsPertGroupMember]

    @swagger_auto_schema(operation_summary="Compute PERT schedule (ES/EF/LS/LF/slack) and critical path")
    def get(self, request, objective_id):
        objective = get_object_or_404(
            Objective.objects.select_related('group__organisation', 'creator__user'),
            id=objective_id,
        )
        self.check_object_permissions(request, objective)
        return Response(_compute_pert_schedule(objective), status=status.HTTP_200_OK)
