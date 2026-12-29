from rest_framework import serializers
from .models import Objective, Node, Edge


class ObjectiveSerializer(serializers.ModelSerializer):
    creator_username = serializers.CharField(source='creator.user.username', read_only=True)
    group_name = serializers.CharField(source='group.group_name', read_only=True)
    nodes_count = serializers.SerializerMethodField()
    edges_count = serializers.SerializerMethodField()

    class Meta:
        model = Objective
        fields = [
            'id',
            'group',
            'group_name',
            'task_name',
            'description',
            'creator',
            'creator_username',
            'nodes_count',
            'edges_count',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'group',
            'group_name',
            'creator',
            'creator_username',
            'nodes_count',
            'edges_count',
            'created_at',
            'updated_at',
        ]

    def get_nodes_count(self, obj):
        return obj.nodes.count()

    def get_edges_count(self, obj):
        return obj.edges.count()


class NodeSerializer(serializers.ModelSerializer):
    creator_username = serializers.CharField(source='creator.user.username', read_only=True)
    expected_time = serializers.FloatField(read_only=True)
    variance = serializers.FloatField(read_only=True)

    class Meta:
        model = Node
        fields = [
            'id',
            'objective',
            'creator',
            'creator_username',
            'title',
            'description',
            'optimistic_time',
            'most_likely_time',
            'pessimistic_time',
            'expected_time',
            'variance',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'objective',
            'creator',
            'creator_username',
            'expected_time',
            'variance',
            'created_at',
            'updated_at',
        ]

    def validate(self, attrs):
        instance = getattr(self, 'instance', None)
        o = attrs.get('optimistic_time', instance.optimistic_time if instance else 1.0)
        m = attrs.get('most_likely_time', instance.most_likely_time if instance else 1.0)
        p = attrs.get('pessimistic_time', instance.pessimistic_time if instance else 1.0)

        if o < 0 or m < 0 or p < 0:
            raise serializers.ValidationError("Duration estimates must be >= 0.")
        if not (o <= m <= p):
            raise serializers.ValidationError(
                "PERT estimates must satisfy: optimistic_time <= most_likely_time <= pessimistic_time."
            )
        return attrs


class EdgeSerializer(serializers.ModelSerializer):
    creator_username = serializers.CharField(source='creator.user.username', read_only=True)
    predecessor_title = serializers.CharField(source='predecessor.title', read_only=True)
    successor_title = serializers.CharField(source='successor.title', read_only=True)

    class Meta:
        model = Edge
        fields = [
            'id',
            'objective',
            'creator',
            'creator_username',
            'predecessor',
            'predecessor_title',
            'successor',
            'successor_title',
            'created_at',
        ]
        read_only_fields = [
            'id',
            'objective',
            'creator',
            'creator_username',
            'predecessor_title',
            'successor_title',
            'created_at',
        ]

    def validate(self, attrs):
        objective = self.context.get('objective')
        predecessor = attrs.get('predecessor')
        successor = attrs.get('successor')

        if not predecessor or not successor:
            raise serializers.ValidationError("Both predecessor and successor are required.")

        if predecessor.id == successor.id:
            raise serializers.ValidationError("A node cannot have an edge to itself.")

        if objective:
            if predecessor.objective_id != objective.id:
                raise serializers.ValidationError(
                    {"predecessor": "Predecessor node does not belong to this objective."}
                )
            if successor.objective_id != objective.id:
                raise serializers.ValidationError(
                    {"successor": "Successor node does not belong to this objective."}
                )
            if (
                predecessor.objective.group_id != objective.group_id
                or successor.objective.group_id != objective.group_id
            ):
                raise serializers.ValidationError("Nodes must belong to the same group as the objective.")

        return attrs
