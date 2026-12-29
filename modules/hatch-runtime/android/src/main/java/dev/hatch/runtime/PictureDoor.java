package dev.hatch.runtime;

import com.facebook.common.references.CloseableReference;
import com.facebook.datasource.DataSource;
import com.facebook.datasource.DataSources;
import com.facebook.drawee.backends.pipeline.Fresco;
import com.facebook.drawee.backends.pipeline.PipelineDraweeControllerBuilder;
import com.facebook.drawee.backends.pipeline.PipelineDraweeControllerFactory;
import com.facebook.drawee.interfaces.DraweeController;
import com.facebook.imagepipeline.image.CloseableImage;
import com.facebook.imagepipeline.request.ImageRequest;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.modules.fresco.FrescoModule;
import expo.modules.kotlin.services.AppGuard;
import java.io.IOException;
import java.lang.reflect.Field;
import java.util.HashSet;

/**
 * What loads the picture of an Image (ReactDoors.kt): every address it is given passes here, cached or not.
 * In Java, because React Native passes no caller context, and Fresco's types say to Kotlin that there is
 * always one: Kotlin's own check would stop the app at the first picture.
 */
final class PictureDoor extends PipelineDraweeControllerBuilder {
  static final String REFUSED = "This app may not use this file";
  private final ReactApplicationContext context;

  private PictureDoor(ReactApplicationContext context, PipelineDraweeControllerFactory factory) {
    super(context, factory, Fresco.getImagePipeline(), new HashSet<>(), new HashSet<>());
    this.context = context;
  }

  static PictureDoor of(ReactApplicationContext context) {
    if (!Fresco.hasBeenInitialized()) context.getNativeModule(FrescoModule.class);
    try {
      Field field = PipelineDraweeControllerBuilder.class.getDeclaredField("mPipelineDraweeControllerFactory");
      field.setAccessible(true);
      return new PictureDoor(context, (PipelineDraweeControllerFactory) field.get(Fresco.newDraweeControllerBuilder()));
    } catch (ReflectiveOperationException e) {
      throw new IllegalStateException("Fresco has changed: pictures cannot be checked", e);
    }
  }

  @Override
  protected DataSource<CloseableReference<CloseableImage>> getDataSourceForRequest(
      DraweeController controller, String controllerId, ImageRequest imageRequest, Object callerContext, CacheLevel cacheLevel) {
    if (AppGuard.refuses(context, imageRequest.getSourceUri().toString()))
      return DataSources.immediateFailedDataSource(new IOException(REFUSED));
    return super.getDataSourceForRequest(controller, controllerId, imageRequest, callerContext, cacheLevel);
  }
}
