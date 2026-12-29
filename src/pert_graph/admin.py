from django.contrib import admin
from .models import Objective, Node, Edge


@admin.register(Objective)
class ObjectiveAdmin(admin.ModelAdmin):
    list_display = ('task_name', 'group', 'creator', 'created_at')
    search_fields = ('task_name', 'group__group_name')


@admin.register(Node)
class NodeAdmin(admin.ModelAdmin):
    list_display = ('title', 'objective', 'creator', 'optimistic_time', 'most_likely_time', 'pessimistic_time')
    search_fields = ('title', 'objective__task_name')


@admin.register(Edge)
class EdgeAdmin(admin.ModelAdmin):
    list_display = ('objective', 'predecessor', 'successor', 'creator', 'created_at')
