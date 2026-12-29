from collections import defaultdict, deque
from uuid import uuid4
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q
from core.models import AppUser
from group.models import Group


def is_user_in_group(group, app_user) -> bool:
    """Return True if app_user belongs to group (member, admin, or org owner)."""
    if not group or not app_user:
        return False
    return (
        group.memberships.filter(user_id=app_user.id).exists()
        or group.group_admin_id == app_user.id
        or group.organisation.owner_id == app_user.id
    )


class Objective(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name='objectives')
    task_name = models.CharField(max_length=120)
    description = models.TextField(blank=True, default='')
    creator = models.ForeignKey(AppUser, on_delete=models.CASCADE, related_name='created_objectives')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def clean(self):
        if self.group_id and self.creator_id:
            if not is_user_in_group(self.group, self.creator):
                raise ValidationError("Creator does not belong to this group.")

    def save(self, *args, **kwargs):
        self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self):
        return self.task_name


class Node(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    creator = models.ForeignKey(AppUser, on_delete=models.CASCADE, related_name='created_nodes')
    objective = models.ForeignKey(Objective, on_delete=models.CASCADE, related_name='nodes')
    title = models.CharField(max_length=120)
    description = models.TextField(blank=True, default='')

    # PERT three-point duration estimates
    optimistic_time = models.FloatField(default=1.0, validators=[MinValueValidator(0.0)])
    most_likely_time = models.FloatField(default=1.0, validators=[MinValueValidator(0.0)])
    pessimistic_time = models.FloatField(default=1.0, validators=[MinValueValidator(0.0)])

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    successors = models.ManyToManyField(
        'self',
        through='Edge',
        through_fields=('predecessor', 'successor'),
        symmetrical=False,
        related_name='predecessors',
    )

    @property
    def expected_time(self) -> float:
        return round((self.optimistic_time + 4.0 * self.most_likely_time + self.pessimistic_time) / 6.0, 4)

    @property
    def variance(self) -> float:
        std_dev = (self.pessimistic_time - self.optimistic_time) / 6.0
        return round(std_dev ** 2, 4)

    def clean(self):
        if (
            self.optimistic_time is not None
            and self.most_likely_time is not None
            and self.pessimistic_time is not None
        ):
            if not (self.optimistic_time <= self.most_likely_time <= self.pessimistic_time):
                raise ValidationError(
                    "PERT estimates must satisfy: optimistic_time <= most_likely_time <= pessimistic_time."
                )

        if self.objective_id and self.creator_id:
            if not is_user_in_group(self.objective.group, self.creator):
                raise ValidationError("Node creator does not belong to this objective's group.")

    def save(self, *args, **kwargs):
        self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self):
        if self.objective_id:
            return f"{self.title} ({self.objective_id})"
        return self.title


class Edge(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    objective = models.ForeignKey(Objective, on_delete=models.CASCADE, related_name='edges')
    creator = models.ForeignKey(
        AppUser,
        on_delete=models.CASCADE,
        related_name='created_edges',
        null=True,
        blank=True,
    )
    predecessor = models.ForeignKey(
        Node,
        on_delete=models.CASCADE,
        related_name='outgoing_edges',
    )
    successor = models.ForeignKey(
        Node,
        on_delete=models.CASCADE,
        related_name='incoming_edges',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['predecessor', 'successor'],
                name='unique_edge_pair',
            ),
            models.CheckConstraint(
                condition=~Q(predecessor=F('successor')),
                name='prevent_self_loop',
            ),
        ]

    def clean(self):
        if not self.objective_id and self.predecessor_id:
            self.objective_id = self.predecessor.objective_id

        if self.predecessor_id and self.successor_id:
            if self.predecessor_id == self.successor_id:
                raise ValidationError("A node cannot have an edge to itself.")

        if self.predecessor_id and self.successor_id and self.objective_id:
            if (
                self.predecessor.objective_id != self.objective_id
                or self.successor.objective_id != self.objective_id
            ):
                raise ValidationError(
                    "Both predecessor and successor must belong to the edge's objective."
                )

            if self.predecessor.objective.group_id != self.successor.objective.group_id:
                raise ValidationError("Cannot link nodes belonging to different groups.")

            if self.creator_id and not is_user_in_group(self.objective.group, self.creator):
                raise ValidationError("Edge creator does not belong to this objective's group.")

            # Prevent duplicate edge with clean ValidationError before DB IntegrityError
            duplicate_exists = (
                Edge.objects.filter(
                    predecessor_id=self.predecessor_id,
                    successor_id=self.successor_id,
                )
                .exclude(pk=self.pk)
                .exists()
            )
            if duplicate_exists:
                raise ValidationError("This edge already exists.")

            # DAG cycle check: if predecessor is reachable from successor, adding predecessor -> successor creates a cycle
            adj = defaultdict(list)
            existing_pairs = (
                Edge.objects.filter(objective_id=self.objective_id)
                .exclude(pk=self.pk)
                .values_list('predecessor_id', 'successor_id')
            )
            for src, dst in existing_pairs:
                adj[src].append(dst)

            visited = set()
            queue = deque([self.successor_id])
            while queue:
                current = queue.popleft()
                if current == self.predecessor_id:
                    raise ValidationError("Adding this edge would create a cycle in the PERT graph.")
                if current in visited:
                    continue
                visited.add(current)
                for nxt in adj.get(current, ()):
                    if nxt not in visited:
                        queue.append(nxt)

    def save(self, *args, **kwargs):
        self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.predecessor_id} -> {self.successor_id}"
