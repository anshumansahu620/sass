from rest_framework import serializers
from .models import AppUser, Otp
from .utils import send_otp_email
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.transaction import on_commit


User = get_user_model()


class AppUserRegisterSerializer(serializers.ModelSerializer):
    username = serializers.CharField(write_only=True)
    email = serializers.EmailField(write_only=True)
    password = serializers.CharField(write_only=True)

    class Meta:
        model = AppUser
        fields = ['username', 'password', 'email', 'avatar']

    def validate(self, data):
        email = data.get('email')
        username = data.get('username')

        errors = {}

        if User.objects.filter(email=email).exists():
            errors['email'] = "Email already exists"

        if User.objects.filter(username=username).exists():
            errors['username'] = "Username already exists"

        if errors:
            raise serializers.ValidationError(errors)

        return data

    @transaction.atomic
    def create(self, validated_data):
        password = validated_data.pop('password')
        email = validated_data.pop('email')
        username = validated_data.pop('username')

        # Create auth user
        user = User.objects.create_user(
            email=email,
            username=username,
            password=password
        )
        user.is_active = False
        user.save()

        
        app_user = AppUser.objects.create(user=user, **validated_data)

        
        otp_code = Otp.generate_otp()
        Otp.objects.create(user=app_user, otp=otp_code)

        
        on_commit(lambda: send_otp_email(
            email=email,
            otp_code=otp_code,
            user=user,
        ))

        return app_user


class VerifyOTPSerializer(serializers.Serializer):


    email = serializers.EmailField()
    otp = serializers.IntegerField()


class ResendOTPSerializer(serializers.Serializer):
    email = serializers.EmailField()


class ResetPasswordSerializer(serializers.Serializer):
    password = serializers.CharField()
    new_password = serializers.CharField()


class DeleteAccountSerializer(serializers.Serializer):
    password = serializers.CharField()


class ForgotPasswordSerializer(serializers.Serializer):
    email = serializers.EmailField()


class ForgotPasswordConfirmSerializer(serializers.Serializer):
    email = serializers.EmailField()
    otp = serializers.IntegerField()
    new_password = serializers.CharField()


class UserProfileSerializer(serializers.ModelSerializer):
    app_user_id = serializers.IntegerField(source='id', read_only=True)
    user_id = serializers.IntegerField(read_only=True)
    username = serializers.CharField(source='user.username', read_only=True)
    email = serializers.EmailField(source='user.email', read_only=True)
    first_name = serializers.CharField(source='user.first_name', required=False, allow_blank=True, max_length=150)
    last_name = serializers.CharField(source='user.last_name', required=False, allow_blank=True, max_length=150)

    class Meta:
        model = AppUser
        fields = [
            'app_user_id',
            'user_id',
            'username',
            'email',
            'first_name',
            'last_name',
            'avatar',
        ]

    def update(self, instance, validated_data):
        user_data = validated_data.pop('user', {})
        user_changed = False
        for attr in ('first_name', 'last_name'):
            if attr in user_data:
                setattr(instance.user, attr, user_data[attr])
                user_changed = True
        if user_changed:
            instance.user.save(update_fields=['first_name', 'last_name'])

        if 'avatar' in validated_data:
            instance.avatar = validated_data['avatar'] or None
            instance.save(update_fields=['avatar'])

        return instance
