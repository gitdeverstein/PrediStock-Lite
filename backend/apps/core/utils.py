"""Shared response envelope. OCR now belongs to apps.stock.ocr."""
from rest_framework.response import Response

class StandardResponse:
    def __init__(self, success=True, message="", data=None):
        self.success = success
        self.message = message
        self.data = data

    def to_dict(self):
        return {
            "success": self.success,
            "message": self.message,
            "data": self.data
        }

    @classmethod
    def render(cls, data=None, message="", status_code=200):
        success = status_code < 400
        return Response(
            {
                "success": success,
                "message": message,
                "data": data,
            },
            status=status_code
        )
