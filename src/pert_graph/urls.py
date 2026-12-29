from django.urls import path
from . import views

urlpatterns = [
    path('groups/<uuid:group_id>/objectives/', views.GroupObjectivesView.as_view(), name='pert-group-objectives'),
    path('objectives/<uuid:objective_id>/', views.ObjectiveDetailView.as_view(), name='pert-objective-detail'),
    path('objectives/<uuid:objective_id>/nodes/', views.ObjectiveNodesView.as_view(), name='pert-objective-nodes'),
    path('objectives/<uuid:objective_id>/edges/', views.ObjectiveEdgesView.as_view(), name='pert-objective-edges'),
    path('objectives/<uuid:objective_id>/graph/', views.ObjectivePertGraphView.as_view(), name='pert-objective-graph'),
    path('nodes/<uuid:node_id>/', views.NodeDetailView.as_view(), name='pert-node-detail'),
    path('edges/<uuid:edge_id>/', views.EdgeDetailView.as_view(), name='pert-edge-detail'),
]
