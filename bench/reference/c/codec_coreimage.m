/* Apple's Core Image, macOS 27.3 arm64: CIRAWFilter, the direct way to the RAW engine behind ImageIO. It develops from the
 * sensor for every camera, on the GPU, and --want sets its scale. The context stays from run to run, as in a program that
 * opens many files. coreimage-draft is Apple's faster mode with less precision. */
#import <CoreImage/CoreImage.h>
#import <CoreServices/CoreServices.h>
#include "refc.h"

#pragma clang diagnostic ignored "-Wdeprecated-declarations"

static int decode_raw(const job_t *job, result_t *res, BOOL draft) {
    @autoreleasepool {
        static CIContext *context;
        if (!context) context = [CIContext contextWithOptions:@{kCIContextCacheIntermediates : @NO}];
        NSString *type = CFBridgingRelease(UTTypeCreatePreferredIdentifierForTag(
            kUTTagClassFilenameExtension, (__bridge CFStringRef)@(job->file).pathExtension, NULL));
        if (!type || !UTTypeConformsTo((__bridge CFStringRef)type, kUTTypeRawImage)) return REFC_UNSUPPORTED;
        NSData *data = [NSData dataWithBytesNoCopy:(void *)job->in length:job->in_len freeWhenDone:NO];
        CIRAWFilter *filter = [CIRAWFilter filterWithImageData:data identifierHint:type];
        CGFloat edge = MAX(filter.nativeSize.width, filter.nativeSize.height);
        if (!filter || edge < 1) return REFC_UNSUPPORTED;
        filter.scaleFactor = job->want > 0 ? MIN(1, job->want / edge) : 1;
        filter.draftModeEnabled = draft;
        CIImage *image = filter.outputImage;
        CGRect all = CGRectIntegral(image.extent);
        if (!image || CGRectIsEmpty(all)) return REFC_UNSUPPORTED;
        size_t w = all.size.width, h = all.size.height;
        uint8_t *out = malloc(w * h * 4);
        if (!out) return 6;
        CGColorSpaceRef srgb = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        [context render:image toBitmap:out rowBytes:w * 4 bounds:all format:kCIFormatRGBA8 colorSpace:srgb];
        CGColorSpaceRelease(srgb);
        *res = (result_t){.out = out, .out_len = w * h * 4, .w = (int)w, .h = (int)h, .threads_used = 1};
        return 0;
    }
}

static int decode_normal(const job_t *job, result_t *res) { return decode_raw(job, res, NO); }
static int decode_draft(const job_t *job, result_t *res) { return decode_raw(job, res, YES); }

static const entry_t entries[] = {
    {"coreimage", "decode", "raw", "macOS-27.3", decode_normal},
    {"coreimage-draft", "decode", "raw", "macOS-27.3", decode_draft},
};

const entry_t *coreimage_entries(size_t *n) {
    *n = sizeof entries / sizeof entries[0];
    return entries;
}
