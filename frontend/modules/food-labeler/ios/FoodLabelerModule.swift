import ExpoModulesCore
import Vision

// Says what is in a picture, on the phone itself, with Apple's Vision: "food", "dessert",
// "salad" and the like. Auto-scan uses it to pass over gallery photos that are not food
// (people, documents, places) without them ever leaving the phone.

public class FoodLabelerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FoodLabeler")

    // What the picture at `uri` (a file:// address) shows, most likely first.
    AsyncFunction("label") { (uri: URL, promise: Promise) in
      DispatchQueue.global(qos: .utility).async {
        let request = VNClassifyImageRequest()
        let handler = VNImageRequestHandler(url: uri, options: [:])
        do {
          try handler.perform([request])
          let labels = (request.results ?? [])
            .filter { $0.confidence >= 0.1 }
            .sorted { $0.confidence > $1.confidence }
            .map { ["label": $0.identifier, "confidence": Double($0.confidence)] }
          promise.resolve(labels)
        } catch {
          promise.reject("ERR_FOOD_LABELER", error.localizedDescription)
        }
      }
    }
  }
}
