from rest_framework_simplejwt.views import (
    TokenObtainPairView,
    TokenRefreshView,
)
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from .views import (
    RegisterView,
    VerifyOTP,
    ResendOtp,
    ResetPassword,
    DeleteUser,
)
from rest_framework.throttling import ScopedRateThrottle
from django.urls import path 

class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token['username'] = user.username
        return token


class MyTokenObtainPairView(TokenObtainPairView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'
    serializer_class = CustomTokenObtainPairSerializer

urlpatterns = [
    path('api/register/', RegisterView.as_view(), name='register'),
    path('api/verify-otp/', VerifyOTP.as_view(), name='verify-otp'),
    path('api/resend-otp/', ResendOtp.as_view(), name='resend-otp'),
    path('api/reset-password/', ResetPassword.as_view(), name='reset-password'),
    path('api/delete-acc/', DeleteUser.as_view(), name='delete-user'),
    path('api/token/', MyTokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('api/token/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
]

