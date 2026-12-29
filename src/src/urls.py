"""
URL configuration for src project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.0/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.contrib import admin
from django.http import HttpResponse
from django.urls import path, include, re_path
from django.conf import settings
from django.conf.urls.static import static
from rest_framework import permissions
from drf_yasg.views import get_schema_view
from drf_yasg import openapi

schema_view = get_schema_view(
    openapi.Info(
        title="SASS Platform API",
        default_version='v1',
        description=(
            "Interactive Swagger UI for API testing and exploration.\n\n"
            "### How to Authenticate for Protected Endpoints:\n"
            "1. Obtain a token via `/core/api/token/`\n"
            "2. Click the **Authorize** button on the top right\n"
            "3. Enter `Bearer <your_access_token>`\n"
            "4. Test protected endpoints directly from Swagger UI!"
        ),
        terms_of_service="https://www.google.com/policies/terms/",
        contact=openapi.Contact(email="support@sass.local"),
        license=openapi.License(name="BSD License"),
    ),
    public=True,
    permission_classes=(permissions.AllowAny,),
    authentication_classes=(),
)

def api_tester_view(request):
    candidates = [
        settings.BASE_DIR / 'frontend' / 'index.html',
        settings.BASE_DIR.parent / 'frontend' / 'index.html',
    ]
    for path_candidate in candidates:
        if path_candidate.exists():
            return HttpResponse(path_candidate.read_text(encoding='utf-8'), content_type='text/html')
    return HttpResponse('Frontend tester not found.', status=404)


urlpatterns = [
    path('admin/', admin.site.urls),
    path('core/', include('core.urls')),
    path('group/', include('group.urls')),
    path('pert/', include('pert_graph.urls')),
    path('tester/', api_tester_view, name='api-tester'),
    path('app/', api_tester_view, name='api-tester-app'),

    # Swagger UI & OpenAPI Specification Routes
    re_path(r'^swagger(?P<format>\.json|\.yaml)$', schema_view.without_ui(cache_timeout=0), name='schema-json'),
    path('swagger/', schema_view.with_ui('swagger', cache_timeout=0), name='schema-swagger-ui'),
    path('redoc/', schema_view.with_ui('redoc', cache_timeout=0), name='schema-redoc'),
    path('', schema_view.with_ui('swagger', cache_timeout=0), name='schema-root'),
]

if settings.DEBUG:
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

