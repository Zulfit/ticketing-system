import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  PayloadTooLargeException,
} from '@nestjs/common';

@Catch(PayloadTooLargeException)
export class PhotoSizeFilter implements ExceptionFilter {
  catch(_exception: PayloadTooLargeException, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<{
      status: (code: number) => { json: (body: unknown) => void };
    }>();
    response.status(400).json({
      statusCode: 400,
      message: 'A photo over 5 MB is refused',
      error: 'Bad Request',
    });
  }
}
