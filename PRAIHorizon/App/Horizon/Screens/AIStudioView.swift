import PhotosUI
import SwiftUI
import HorizonAI
import HorizonCore
import HorizonDesignSystem
import HorizonSecurity

struct AIStudioView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.hzTheme) private var theme
    @State private var request = GenerationRequest(prompt: "")
    @State private var referenceItem: PhotosPickerItem?
    @State private var referenceData: Data?
    @State private var referencePreview: UIImage?
    @State private var askConsent = false
    @State private var isGenerating = false
    @State private var results: [GeneratedImage] = []
    @State private var errorMessage: String?
    @State private var task: Task<Void, Never>?
    @FocusState private var promptFocused: Bool

    private let swatches = ["#FF9A3C", "#FF6B4A", "#F472B6", "#7C5CFF", "#5FB4FF", "#38BDF8", "#3DFFB0", "#7BD389", "#F5E6C8", "#000000"].compactMap(HexColor.init(hex:))
    private var isDemo: Bool { model.generation.isDemo }
    private var capabilities: ProviderCapabilities { model.generation.provider.capabilities }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if isDemo { demoBanner }
                    promptSection
                    styleSection
                    colourSection
                    formatSection
                    if !isDemo && capabilities.supportsReferenceImage { referenceSection }
                    generateSection
                    if !results.isEmpty { resultsSection }
                    promptLibrarySection
                }
                .padding(HZLayout.screenMargin)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(theme.background.ignoresSafeArea())
            .navigationTitle("AI Studio")
            .onChange(of: referenceItem) { _, item in Task { await loadReference(item) } }
            .confirmationDialog("Send your photo to the image service?", isPresented: $askConsent, titleVisibility: .visible) {
                Button("Send and generate") { model.settings.aiUploadConsent = true; generate() }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Your reference photo will be uploaded to \(model.generation.provider.displayName) to create this wallpaper. It is sent only when you generate. You can withdraw this permission in Settings.")
            }
        }
    }

    private var demoBanner: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Demo mode", systemImage: "info.circle.fill").font(.headline)
            Text("No image service is connected, so nothing can be generated yet. You can write, enhance and save prompts. See API_SETUP.md to connect your own backend.")
                .font(.subheadline)
                .foregroundStyle(theme.textSecondary)
        }
        .foregroundStyle(theme.textPrimary)
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.accent.opacity(0.14), in: RoundedRectangle(cornerRadius: HZRadius.lg, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private var promptSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: "Describe your wallpaper")
            TextField("A quiet alpine lake at first light…", text: $request.prompt, axis: .vertical)
                .lineLimit(3...6)
                .focused($promptFocused)
                .padding(14)
                .background(theme.surface, in: RoundedRectangle(cornerRadius: HZRadius.lg, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: HZRadius.lg, style: .continuous).stroke(theme.border))
                .accessibilityLabel("Prompt")
            HStack {
                Text("\(request.prompt.count)/\(PromptValidator.maxLength)")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(request.prompt.count > PromptValidator.maxLength ? Color.red : theme.textTertiary)
                Spacer()
                Button("Save prompt") {
                    model.toast = model.prompts.save(request.prompt, styleID: request.styleID) ? "Prompt saved" : "Already saved"
                }
                .font(.subheadline)
                .frame(minHeight: 44)
                .disabled(PromptValidator.sanitise(request.prompt).isEmpty)
            }
            Toggle("Enhance prompt", isOn: $request.enhance)
            if request.enhance && !PromptValidator.sanitise(request.prompt).isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("WHAT WILL BE SENT").font(.hzOverline).tracking(1.2).foregroundStyle(theme.textTertiary)
                    Text(PromptEnhancer.enhance(request)).font(.footnote).foregroundStyle(theme.textSecondary)
                }
                .accessibilityElement(children: .combine)
            }
            if isDemo || capabilities.supportsNegativePrompt {
                TextField("Leave out (optional): people, text…", text: $request.negativePrompt)
                    .padding(14)
                    .background(theme.surface, in: RoundedRectangle(cornerRadius: HZRadius.lg, style: .continuous))
                    .accessibilityLabel("Negative prompt")
            }
        }
        .foregroundStyle(theme.textPrimary)
    }

    private var styleSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: "Style")
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(StylePreset.all) { preset in
                        Chip(title: preset.name, isSelected: request.styleID == preset.id) { request.styleID = preset.id }
                    }
                }
            }
        }
    }

    private var colourSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: "Colours", subtitle: "Up to \(PromptValidator.maxColors)")
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 4) {
                    ForEach(swatches, id: \.self) { colour in
                        let selected = request.colors.contains(colour)
                        Button {
                            if selected { request.colors.removeAll { $0 == colour } }
                            else if request.colors.count < PromptValidator.maxColors { request.colors.append(colour) }
                        } label: {
                            Circle().fill(Color(colour)).frame(width: 34, height: 34)
                                .overlay(Circle().stroke(theme.border, lineWidth: 1))
                                .overlay(Circle().stroke(theme.accent, lineWidth: selected ? 3 : 0).padding(-4))
                                .frame(width: 46, height: 46)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("\(colour.family.displayName) \(colour.hex)")
                        .accessibilityAddTraits(selected ? .isSelected : [])
                    }
                }
            }
        }
    }

    private var formatSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHeader(title: "Format", subtitle: "\(request.outputSize.width) × \(request.outputSize.height)")
            Picker("Aspect ratio", selection: $request.aspect) {
                ForEach(AspectPreset.allCases) { Text($0.displayName).tag($0) }
            }
            .pickerStyle(.segmented)
            Picker("Resolution", selection: $request.resolution) {
                ForEach(ResolutionTier.allCases) { Text($0.displayName).tag($0) }
            }
            .pickerStyle(.segmented)
            Stepper("Variations: \(request.variations)", value: $request.variations, in: 1...PromptValidator.maxVariations)
                .foregroundStyle(theme.textPrimary)
        }
    }

    private var referenceSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: "Reference image", subtitle: "Optional. Uploaded only after you agree.")
            HStack(spacing: 12) {
                if let referencePreview {
                    Image(uiImage: referencePreview).resizable().scaledToFill().frame(width: 64, height: 64)
                        .clipShape(RoundedRectangle(cornerRadius: HZRadius.md, style: .continuous))
                        .accessibilityLabel("Selected reference image")
                    Button("Remove", role: .destructive) { referenceItem = nil; referenceData = nil; self.referencePreview = nil }
                        .frame(minHeight: 44)
                }
                PhotosPicker(selection: $referenceItem, matching: .images) {
                    Label(referencePreview == nil ? "Choose photo" : "Change", systemImage: "photo")
                        .frame(minHeight: 44)
                }
            }
        }
    }

    private var generateSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            if isGenerating {
                HStack(spacing: 12) {
                    ProgressView()
                    Text("Generating…").foregroundStyle(theme.textPrimary)
                    Spacer()
                    Button("Cancel") { task?.cancel() }.frame(minHeight: 44)
                }
            } else {
                Button(isDemo ? "Generation unavailable in demo mode" : (results.isEmpty ? "Generate" : "Regenerate")) { startGenerate() }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(isDemo || PromptValidator.sanitise(request.prompt).count < 3)
            }
            if let errorMessage {
                Label(errorMessage, systemImage: "exclamationmark.triangle")
                    .font(.footnote)
                    .foregroundStyle(.red)
            }
        }
    }

    private var resultsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHeader(title: "Results")
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                ForEach(Array(results.enumerated()), id: \.offset) { index, image in
                    if let ui = ImagePipeline.downsample(data: image.data, maxPixel: 900) {
                        Image(uiImage: ui).resizable().scaledToFit()
                            .clipShape(RoundedRectangle(cornerRadius: HZRadius.lg, style: .continuous))
                            .accessibilityLabel("Generated wallpaper \(index + 1)")
                            .contextMenu {
                                Button("Save to Photos", systemImage: "arrow.down.to.line") { saveResult(image) }
                                if capabilities.supportsUpscaling { Button("Upscale 2×", systemImage: "arrow.up.left.and.arrow.down.right") { upscale(index) } }
                            }
                    }
                }
            }
            Text("Touch and hold a result to save or upscale it.").font(.footnote).foregroundStyle(theme.textSecondary)
        }
    }

    private var promptLibrarySection: some View {
        VStack(alignment: .leading, spacing: 12) {
            if !model.prompts.saved.isEmpty {
                SectionHeader(title: "Saved prompts")
                ForEach(model.prompts.saved) { saved in
                    promptRow(saved.text) { model.prompts.remove(saved.id) }
                }
            }
            if !model.prompts.history.isEmpty {
                HStack {
                    SectionHeader(title: "History")
                    Button("Clear") { model.prompts.clearHistory() }.font(.subheadline).frame(minHeight: 44)
                }
                ForEach(model.prompts.history.prefix(8)) { item in promptRow(item.text, onDelete: nil) }
            }
            SectionHeader(title: "Ideas to start from")
            ForEach(PromptLibrary.starters, id: \.self) { idea in promptRow(idea, onDelete: nil) }
        }
    }

    private func promptRow(_ text: String, onDelete: (() -> Void)?) -> some View {
        HStack {
            Button { request.prompt = text; promptFocused = true } label: {
                Text(text).font(.subheadline).foregroundStyle(theme.textPrimary).multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            }
            .buttonStyle(.plain)
            .accessibilityHint("Uses this prompt")
            if let onDelete {
                Button(role: .destructive, action: onDelete) { Image(systemName: "trash").frame(width: 44, height: 44) }
                    .accessibilityLabel("Delete saved prompt")
            }
        }
        .padding(.horizontal, 14)
        .background(theme.surface, in: RoundedRectangle(cornerRadius: HZRadius.md, style: .continuous))
    }

    // MARK: Actions

    private func loadReference(_ item: PhotosPickerItem?) async {
        guard let item, let data = try? await item.loadTransferable(type: Data.self) else { return }
        // Validate before decoding: type, byte size and pixel dimensions.
        guard (try? ImageValidator().validate(data)) != nil else {
            errorMessage = "That image can't be used. Choose a JPEG, PNG or HEIC under 25 MB."
            referenceItem = nil
            return
        }
        referenceData = data
        referencePreview = ImagePipeline.downsample(data: data, maxPixel: 256)
    }

    private func startGenerate() {
        promptFocused = false
        if referenceData != nil && !model.settings.aiUploadConsent { askConsent = true } else { generate() }
    }

    private func generate() {
        errorMessage = nil
        isGenerating = true
        let current = request, reference = referenceData, consent = model.settings.aiUploadConsent
        task = Task {
            defer { isGenerating = false }
            do {
                let images = try await model.generation.generate(current, referenceImage: reference, consentToUpload: consent)
                if Task.isCancelled { return }
                results = images
                model.prompts.recordUse(current.prompt, styleID: current.styleID)
                Haptics.play(.success, enabled: model.settings.haptics)
            } catch {
                if Task.isCancelled { return }
                errorMessage = Self.describe(error)
                Haptics.play(.warning, enabled: model.settings.haptics)
            }
        }
    }

    private func upscale(_ index: Int) {
        guard results.indices.contains(index) else { return }
        let data = results[index].data
        Task {
            do { results[index] = try await model.generation.provider.upscale(data, factor: 2); model.toast = "Upscaled" }
            catch { errorMessage = Self.describe(error) }
        }
    }

    private func saveResult(_ image: GeneratedImage) {
        Task {
            do { try await PhotoSaver.save(data: image.data); model.toast = "Saved to Photos" }
            catch { errorMessage = error.localizedDescription }
        }
    }

    static func describe(_ error: Error) -> String {
        guard let error = error as? GenerationError else { return "Something went wrong. Please try again." }
        switch error {
        case .demoMode: return "No image service is connected. Nothing was generated."
        case .invalidPrompt(let reason):
            switch reason {
            case .empty, .tooShort: return "Write a few words describing the wallpaper."
            case .tooLong(let max): return "Keep the prompt under \(max) characters."
            case .tooManyVariations(let max): return "You can request up to \(max) variations."
            case .tooManyColors(let max): return "Choose up to \(max) colours."
            }
        case .consentRequired: return "Permission is needed before your photo can be uploaded."
        case .notConfigured: return "The image service rejected this app's access. Check the backend setup."
        case .rateLimited(let seconds): return seconds.map { "Too many requests. Try again in \($0) seconds." } ?? "Too many requests. Try again shortly."
        case .rejectedByProvider(let message): return message
        case .invalidResponse: return "The image service returned something that isn't a valid image."
        case .network: return "Couldn't reach the image service. Check your connection and try again."
        case .cancelled: return "Cancelled."
        }
    }
}
