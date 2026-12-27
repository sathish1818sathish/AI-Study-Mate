import streamlit as st
import fitz

# Page configuration
st.set_page_config(
    page_title="AI StudyMate",
    page_icon="📚",
    layout="wide"
)

# Application heading
st.title("📚 AI StudyMate")
st.subheader("Document Q&A + Learning Companion")

st.write(
    "Upload your academic PDF documents "
    "and extract text with page numbers."
)

# PDF uploader
uploaded_file = st.file_uploader(
    "Upload your PDF document",
    type=["pdf"]
)

if uploaded_file is not None:

    st.success("PDF uploaded successfully!")

    try:
        # Read PDF
        pdf_document = fitz.open(
            stream=uploaded_file.getvalue(),
            filetype="pdf"
        )

        st.info(
            f"Document: {uploaded_file.name} | "
            f"Total Pages: {len(pdf_document)}"
        )

        extracted_text = []

        # Extract text page by page
        for page_number, page in enumerate(
            pdf_document, start=1
        ):

            page_text = page.get_text("text")

            extracted_text.append(
                f"PAGE {page_number}\n{page_text}"
            )

            with st.expander(
                f"View Page {page_number}"
            ):
                if page_text.strip():
                    st.text_area(
                        f"Extracted Text - Page {page_number}",
                        page_text,
                        height=200,
                        key=f"page_{page_number}"
                    )
                else:
                    st.warning(
                        "No selectable text found on this page."
                    )

        # Complete extracted text
        st.divider()

        st.subheader("Complete Extracted Text")

        full_text = "\n\n".join(extracted_text)

        st.text_area(
            "PDF Content",
            full_text,
            height=400
        )

        st.success(
            "PDF text extraction completed successfully!"
        )

        # Download extracted text
        st.download_button(
            label="Download Extracted Text",
            data=full_text,
            file_name="extracted_text.txt",
            mime="text/plain"
        )

        pdf_document.close()

    except Exception as error:
        st.error(f"PDF Processing Error: {error}")

else:
    st.info("Please upload a PDF document to begin.")